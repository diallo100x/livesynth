// Browser harmonic/percussive separation, with complementary masks.
// Median filtering over time favors tones. Filtering over frequency favors hits.
const N=2048, hop=N/4, bins=N/2+1;
const win=Float64Array.from({length:N},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/N));
const cos=win.map((_,i)=>Math.cos(2*Math.PI*i/N));
const sin=win.map((_,i)=>Math.sin(2*Math.PI*i/N));

function fft(re,im,inverse=false){
  for(let i=1,j=0;i<N;i++){
    let b=N>>1;
    while(j&b){j^=b;b>>=1}
    j^=b;
    if(i<j){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t}
  }
  for(let m=2;m<=N;m*=2){
    for(let base=0;base<N;base+=m){
      for(let k=0;k<m/2;k++){
        const i=base+k,j=i+m/2,idx=k*N/m;
        const c=cos[idx],s=inverse?sin[idx]:-sin[idx];
        const x=c*re[j]-s*im[j],y=c*im[j]+s*re[j];
        re[j]=re[i]-x;im[j]=im[i]-y;re[i]+=x;im[i]+=y;
      }
    }
  }
}

function split(input){
  const frames=Math.ceil(input.length/hop)+3;
  const power=new Float32Array(frames*bins);
  const re=new Float64Array(N),im=new Float64Array(N);
  function analyze(f){
    const a=(f-3)*hop;
    for(let i=0;i<N;i++)re[i]=(input[a+i]||0)*win[i];
    im.fill(0);fft(re,im);
  }
  for(let f=0;f<frames;f++){
    analyze(f);
    for(let k=0;k<bins;k++)power[f*bins+k]=re[k]*re[k]+im[k]*im[k];
  }
  const scratch=new Float32Array(17);
  function median(index,stride,position,total){
    let n=0;
    for(let j=-8;j<=8;j++){
      if(j+position<0||j+position>=total)continue;
      const value=power[index+j*stride];
      let p=n++;
      while(p>0&&scratch[p-1]>value){scratch[p]=scratch[p-1];p--}
      scratch[p]=value;
    }
    return scratch[n>>1];
  }
  const tones=new Float32Array(input.length);
  for(let f=0;f<frames;f++){
    analyze(f);
    for(let k=0;k<bins;k++){
      const index=f*bins+k;
      const h=median(index,bins,f,frames),p=median(index,1,k,bins);
      const mask=h/(h+p+1e-24);
      re[k]*=mask;im[k]*=mask;
      if(k>0&&k<N/2){re[N-k]=re[k];im[N-k]=-im[k]}
    }
    fft(re,im,true);
    const offset=(f-3)*hop;
    for(let i=Math.max(0,-offset);i<N&&offset+i<input.length;i++){
      tones[offset+i]+=re[i]*win[i]/(1.5*N);
    }
  }
  return [tones,input.map((x,i)=>x-tones[i])];
}
self.onmessage=event=>{
  const result=split(event.data);
  self.postMessage(result,result.map(v=>v.buffer));
};
