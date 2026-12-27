// All input and generated samples use 48 kHz. Reuse the separator's FFT.
importScripts('split.js');
const rate=48000;
function reduceRate(x){
  const y=new Float32Array(Math.floor(x.length/8));
  for(let i=0;i<y.length;i++)for(let j=0;j<8;j++)y[i]+=x[8*i+j]/8;
  return y;
}
function estimate(x){
  const y=reduceRate(x), re=new Float64Array(N), im=new Float64Array(N);
  const chroma=new Float64Array(12),mag=new Float64Array(bins);
  let low=0,total=0;
  const dominant=new Set();
  for(let i=0;i+N<=y.length;i+=hop){
    for(let j=0;j<N;j++)re[j]=y[i+j]*win[j];
    im.fill(0);fft(re,im);
    for(let j=0;j<bins;j++)mag[j]=Math.hypot(re[j],im[j]);
    let strongest=0;
    for(let j=15;j<550;j++){
      if(mag[j]<mag[j-1]||mag[j]<=mag[j+1])continue;
      const f=(j+.5*(mag[j+1]-mag[j-1])/(2*mag[j]-mag[j+1]-mag[j-1]))*6000/N;
      const pc=Math.round(69+12*Math.log2(f/440))%12;
      chroma[pc]+=mag[j];
      if(mag[j]>mag[strongest])strongest=j;
      if(f<160)low+=mag[j];
      total+=mag[j];
    }
    if(strongest)dominant.add(Math.round(69+12*Math.log2(strongest*6000/N/440))%12);
  }
  // Correlate pitch classes with major and minor key profiles.
  const profiles=[[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],
    [6.33,2.68,3.52,5.38,2.6,3.53,2.54,4.75,3.98,2.69,3.34,3.17]];
  const center=a=>a.map(v=>v-a.reduce((s,b)=>s+b,0)/12);
  const c=center(chroma);
  let key=null,best=.45;
  if(dominant.size>=2&&total>.01&&chroma.filter(v=>v>total*.045).length>=3){
    profiles.forEach((p,m)=>{
      const d=center(p);
      for(let k=0;k<12;k++){
        const score=d.reduce((s,v,i)=>s+v*c[(i+k)%12],0)/(Math.hypot(...c)*Math.hypot(...d));
        if(score>best){best=score;key={k,mode:m?'minor':'major'}}
      }
    });
  }
  const {flux,hits}=transients(x);
  let bpm=null,top=.25;
  if(hits.length>=4&&x.length>=rate*3)for(let lag=30;lag<=100&&lag*3<flux.length;lag++){
    let sum=0,energy=0;
    for(let i=lag;i<flux.length;i++){
      sum+=flux[i]*flux[i-lag];energy+=flux[i]**2+flux[i-lag]**2;
    }
    const s=2*sum/energy*(1-.12*Math.abs(Math.log2(lag/50)));
    if(s>top){top=s;bpm=Math.round(6000/lag)}
  }
  return {key,bpm,bass:low>total*.14,tonal:total>.01,hits:hits.length};
}

function transients(x){
  const flux=[],hits=[],levels=[];
  let last=0;
  for(let i=0;i+480<=x.length;i+=480){
    let power=0;
    for(let j=i;j<i+480;j++)power+=x[j]**2;
    const level=Math.sqrt(power);
    levels.push(level);flux.push(Math.max(0,level-last));last=level;
  }
  const threshold=Math.max(.001,.09*Math.max(...flux));
  for(let i=0;i<flux.length;i++)
    if(flux[i]>threshold&&flux[i]>levels[i]*.22&&flux[i]>=(flux[i+1]||0)&&flux[i]>(flux[i-1]||0)&&
       (!hits.length||i-hits.at(-1)>=8))hits.push(i);
  return {flux,hits};
}

// First strong normalized correlation peak, refined to fractional lag.
function pitch(y,i){
  const corr=new Float64Array(206);
  for(let lag=3;lag<corr.length;lag++){
    let dot=0,power=0;
    for(let j=i;j<i+285;j++){
      const a=y[j],b=y[j+lag];dot+=a*b;power+=a*a+b*b;
    }
    corr[lag]=2*dot/(power+1e-14);
    const l=corr[lag-2],v=corr[lag-1],r=corr[lag];
    if(lag>=5&&v>.78&&v>r&&v>=l){
      const period=lag-1+.5*(r-l)/(2*v-l-r);
      return 69+12*Math.log2(6000/period/440);
    }
  }
}
function segments(x,mode){
  const {hits}=transients(x),events=[];
  if(mode==='drums'){
    hits.forEach((h,i)=>{
      const a=h*480,b=Math.min(x.length,(hits[i+1]||Infinity)*480,a+24000);
      let power=0,high=0;
      for(let j=a+1;j<Math.min(b,a+4800);j++){power+=x[j]**2;high+=(x[j]-x[j-1])**2}
      const root=high/power<.008?36:high/power>.55?42:38;
      events.push({a,b,root,midi:root});
    });
    return events;
  }
  const y=reduceRate(x),gate=Math.max(.00001,Math.sqrt(y.reduce((s,v)=>s+v*v,0)/y.length)*.12);
  let prev;
  const attacks=new Set(hits.map(h=>Math.round(h/2)));
  for(let i=0;i+490<=y.length;i+=120){
    let power=0;
    for(let j=i;j<i+285;j++)power+=y[j]**2;
    if(power<285*gate**2)continue;
    const midi=pitch(y,i),root=Math.round(midi);
    if(!Number.isFinite(midi)||root<23||root>90||
      (mode==='low'&&root>=60)||(mode==='high'&&root<60))continue;
    const a=i*8;
    if(!prev||prev.root!==root||a>prev.b+960||(attacks.has(i/120)&&prev.count>=4)){
      prev={root,midi,a,b:a+960,count:1};events.push(prev);
    }else{
      prev.midi+=(midi-prev.midi)/++prev.count;prev.b=a+960;
    }
  }
  return events.filter(e=>e.count>=3);
}

function retune(x,steps){
  const speed=2**(steps/12);
  return Float32Array.from({length:Math.min(rate,Math.floor((x.length-1)/speed))},(_,i)=>{
    const t=i*speed,j=Math.floor(t);
    return x[j]+(t-j)*(x[j+1]-x[j]);
  });
}
function blend(left,right,root){
  const a=retune(left.samples,root-left.root),b=retune(right.samples,root-right.root);
  const t=(root-left.root)/(right.root-left.root);
  let dot=0;
  for(let i=0;i<Math.min(a.length,b.length,4800);i++)dot+=a[i]*b[i];
  return Float32Array.from({length:Math.max(a.length,b.length)},(_,i)=>
    (1-t)*(a[i]||0)+(dot<0?-t:t)*(b[i]||0));
}
function build(x,mode){
  const drums=mode==='drums',events=segments(x,mode);
  for(const e of events){
    e.b=Math.min(e.b,e.a+rate);
    e.rms=Math.sqrt(x.subarray(e.a,e.b).reduce((s,v)=>s+v*v,0)/(e.b-e.a));
  }
  const peak=events.reduce((s,e)=>Math.max(s,e.rms),0);
  const picks=new Map();
  for(const e of events){
    if(e.rms<Math.max(.00001,peak*.08))continue;
    const kind=e.rms>peak*.82?'accent':!drums&&e.b-e.a<12000?'staccato':'sustain';
    const id=e.root+'-'+kind;
    if(!picks.has(id)||picks.get(id).rms<e.rms)picks.set(id,{...e,kind});
  }
  const anchors=[...picks.values()].sort((a,b)=>a.root-b.root);
  if(!anchors.length)throw Error('No clear notes or hits. Try a cleaner stem, another range or a shorter selection.');
  for(const e of anchors){
    // Align attacks before blending. Pitch frames can start just before a note.
    while(e.a<e.b-480&&Math.abs(x[e.a])<e.rms*.04)e.a++;
    const s=retune(x.subarray(e.a,e.b),e.root-e.midi);
    const scale=.9/s.reduce((p,v)=>Math.max(p,Math.abs(v)),.0001);
    e.samples=s.map((v,i)=>v*scale*Math.min(1,i/48,(s.length-1-i)/480));
  }
  const zones=[];
  for(let root=anchors[0].root;root<=anchors.at(-1).root;root++){
    const layers=[];
    for(const kind of ['staccato','sustain','accent']){
      const group=anchors.filter(e=>e.kind===kind),actual=group.find(e=>e.root===root);
      if(actual)layers.push({root,kind,samples:actual.samples});
      else if(!drums){
        const left=group.filter(e=>e.root<root).at(-1),right=group.find(e=>e.root>root);
        if(left&&right)layers.push({root,kind,synthetic:true,samples:blend(left,right,root)});
      }
    }
    if(!layers.length&&!drums){
      const left=anchors.filter(e=>e.root<root).at(-1),right=anchors.find(e=>e.root>root);
      layers.push({root,kind:'sustain',synthetic:true,samples:blend(left,right,root)});
    }
    layers.forEach((z,i)=>zones.push({...z,lo:drums||root!==anchors[0].root?root:0,
      hi:drums||root!==anchors.at(-1).root?root:127,
      vl:1+Math.floor(i*127/layers.length),vh:Math.floor((i+1)*127/layers.length)}));
  }
  return zones;
}
self.onmessage=({data:{samples,mode}})=>{
  try{
    if(!mode)return self.postMessage(estimate(samples));
    const zones=build(samples,mode);
    self.postMessage(zones,zones.map(z=>z.samples.buffer));
  }catch(e){self.postMessage({error:e.message})}
};
