// Browser-only, single and multi-zone instrument writers. All integer fields are little-endian.
const bytes = s => new TextEncoder().encode(s);
const blank = n => new Uint8Array(n);
function join(...parts) {
  parts = parts.map(p => typeof p === 'string' ? bytes(p) : p);
  const out = blank(parts.reduce((n,p)=>n+p.length,0));
  let i=0;
  for(const p of parts){out.set(p,i);i+=p.length}
  return out;
}
const u16 = (...n) => new Uint8Array(new Uint16Array(n).buffer);
const u32 = (...n) => new Uint8Array(new Uint32Array(n).buffer);
const chunk = (tag,...p) => {
  const data=join(...p);
  return join(tag,u32(data.length),data,blank(data.length%2));
};
const label = s => join(bytes(s.replace(/[^ -~]/g,'?').slice(0,19)),blank(20)).slice(0,20);
function pcm16(samples) {
  return new Uint8Array(Int16Array.from(samples,x=>Math.round(32767*Math.max(-1,Math.min(1,x)))).buffer);
}
function waveFile(samples,rate) {
  return chunk('RIFF','WAVE',chunk('fmt ',u16(1,1),u32(rate,rate*2),u16(2,16)),chunk('data',pcm16(samples)));
}
function soundFont(samples, rate, name, root, attack, release) {
  const tc = sec => Math.round(1200*Math.log2(Math.max(.001,sec)));
  const info=chunk('LIST','INFO',chunk('ifil',u16(2,1)),chunk('isng','EMU8000\0'),chunk('INAM',label(name)));
  const sdta=chunk('LIST','sdta',chunk('smpl',pcm16(samples),blank(92)));
  const pdta=chunk('LIST','pdta',
    chunk('phdr',label(name),blank(18),label('EOP'),u16(0,0,1),blank(12)),
    chunk('pbag',u16(0,0,1,0)),chunk('pmod',blank(10)),chunk('pgen',u16(41,0,0,0)),
    chunk('inst',label(name),u16(0),label('EOI'),u16(1)),
    chunk('ibag',u16(0,0,3,0)),chunk('imod',blank(10)),
    chunk('igen',u16(34,tc(attack),38,tc(release),53,0,0,0)),
    chunk('shdr',label('sample'),u32(0,samples.length,8,samples.length-8,rate),
      u16(root,0,1),label('EOS'),blank(26)));
  return chunk('RIFF','sfbk',info,sdta,pdta);
}
function sfzZip(samples,rate,root,attack,release) {
  const map=bytes('<region> lokey=0 hikey=127 pitch_keycenter='+root+' ampeg_attack='+attack+' ampeg_release='+release+' sample=sample.wav\n');
  return zipFiles([['Instrument.sfz',map],['sample.wav',waveFile(samples,rate)]]);
}
function zipFiles(files){
  let size=0,directory=blank(0);
  const parts=[];
  for(const [name,data] of files){
    let crc=-1;
    for(const byte of data){crc^=byte;for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
    const head=join(u16(20,0,0,0,33),u32(~crc,data.length,data.length),u16(name.length,0));
    directory=join(directory,u32(0x02014b50),u16(20),head,blank(10),u32(size),name);
    parts.push(u32(0x04034b50),head,name,data);size+=4+head.length+name.length+data.length;
  }
  return join(...parts,directory,u32(0x06054b50),u16(0,0,files.length,files.length),u32(directory.length,size),u16(0));
}
function dnaFile(samples,rate,name,root,attack,release,playable) {
  const f0=440*2**((root-69)/12), n=Math.min(samples.length, Math.floor(rate*.35));
  const harmonics=Array.from({length:12},(_,i)=>{
    const w=2*Math.PI*f0*(i+1)/rate;
    if(w>=Math.PI)return 0;
    let re=0,im=0;
    for(let j=0;j<n;j++){
      const v=samples[j]*(1-Math.cos(2*Math.PI*j/n));
      re+=v*Math.cos(w*j);im+=v*Math.sin(w*j);
    }
    return Math.hypot(re,im);
  });
  const max=Math.max(...harmonics,1e-9);
  const reflection={format:'instrument-dna-reflection',version:'0.6.0',name,
    provenance:[{source:'LiveSynth web sampler',rightsStatus:'unverified',redistributionPermitted:false}],
    anchors:[{midi:root,start:0,end:samples.length/rate,articulation:'sustain',enabled:true,
      parameters:{f0:{model:f0},attackSeconds:{model:attack},releaseSeconds:{model:release},
        harmonicAmplitudes:{model:harmonics.map(v=>v/max)}}}],
    global:{},registers:[],sampleSlots:[],performance:{referenceHz:440,layers:{}},
    extensions:{nativePerformance:{engineMode:playable?2:1}}};
  if(!playable)return JSON.stringify(reflection);
  const raw=new Uint8Array(samples.buffer,samples.byteOffset,samples.byteLength);
  let str='';
  for(let i=0;i<raw.length;i+=8192)str+=String.fromCharCode(...raw.subarray(i,i+8192));
  return JSON.stringify({format:'instrument-dna-playable-comparison',version:1,reflection,
    audio:[{midi:root,sampleRate:rate,channels:[btoa(str)]}],audioLayers:[]});
}

function mappedFont(zones,name,a,r){
  const tc=t=>Math.round(1200*Math.log2(Math.max(.001,t)));
  const samples=[],headers=[],bags=[],gens=[];
  let offset=0;
  zones.forEach(({root,kind,lo,hi,vl,vh,samples:data},i)=>{
    const end=offset+data.length;
    samples.push(pcm16(data),blank(92));
    headers.push(label(kind+root),u32(offset,end,offset+8,end-8,48000),u16(root,0,1));
    offset=end+46;
    bags.push(u16(i*5,0));
    gens.push(u16(43,lo+hi*256,44,vl+vh*256,34,tc(a),38,tc(r),53,i));
  });
  return chunk('RIFF','sfbk',
    chunk('LIST','INFO',chunk('ifil',u16(2,1)),chunk('isng','EMU8000\0'),chunk('INAM',label(name))),
    chunk('LIST','sdta',chunk('smpl',...samples)),
    chunk('LIST','pdta',
      chunk('phdr',label(name),blank(18),label('EOP'),u16(0,0,1),blank(12)),
      chunk('pbag',u16(0,0,1,0)),chunk('pmod',blank(10)),chunk('pgen',u16(41,0,0,0)),
      chunk('inst',label(name),u16(0),label('EOI'),u16(zones.length)),
      chunk('ibag',...bags,u16(zones.length*5,0)),chunk('imod',blank(10)),
      chunk('igen',...gens,u16(0,0)),chunk('shdr',...headers,label('EOS'),blank(26))));
}
function mappedFiles({name,zones},fmt,a,r){
  if(fmt==='sf2')return [[name+'.sf2',mappedFont(zones,name,a,r)]];
  if(fmt==='sfz'){
    const files=[],lines=[];
    for(const {root,kind,lo,hi,vl,vh,samples} of zones){
      const path=name+'_'+root+'_'+kind+'.wav';
      files.push([path,waveFile(samples,48000)]);
      lines.push('<region> lokey='+lo+' hikey='+hi+' pitch_keycenter='+root+' lovel='+vl+
        ' hivel='+vh+' ampeg_attack='+a+' ampeg_release='+r+' sample='+path);
    }
    return [[name+'.sfz',bytes(lines.join('\n')+'\n')],...files];
  }
  let doc;
  // DNA requires a base recording at each pitch. Prefer a sustain when present.
  for(const {root,kind,samples} of zones){
    const part=JSON.parse(dnaFile(samples,48000,name,root,a,r,true));
    if(!doc){
      doc={...part,audio:[]};doc.reflection={...part.reflection,anchors:[]};
      doc.reflection.performance.selectedArticulation='sustain';
    }
    const anchor=part.reflection.anchors[0];
    const sample=part.audio[0];
    if(kind==='sustain'||!zones.some(z=>z.root===root&&z.kind==='sustain')&&!doc.audio.some(s=>s.midi===root)){
      doc.reflection.anchors.push(anchor);doc.audio.push(sample);
    }else{
      const layers=doc.reflection.performance.layers;
      (layers[kind]??=[]).push({...anchor,articulation:kind});
      doc.audioLayers.push({...sample,layer:kind});
    }
  }
  return [[name+'.playable.json',bytes(JSON.stringify(doc))]];
}
