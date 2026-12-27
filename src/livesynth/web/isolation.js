'use strict';
const $=id=>document.getElementById(id);
// Keep the original mix, selection and stereo channels until the source changes.
const stemNames=document.body.dataset.stems?.split(',').filter(Boolean)||[];
const demucs=stemNames.length>0;
let original=null, channels=null, isolated=null;
const stemMenu=$('stem');
const stemLabel=id=>({mix:'Original mix',instrumental:'Instrumental',other:'Other instruments',
  harmonic:'Tonal sounds',percussion:'Percussion'}[id]||id[0].toUpperCase()+id.slice(1));

function resetIsolation(mix,audio){
  original=mix;channels=audio;isolated=null;
  stemMenu.replaceChildren(new Option('Original mix','mix'));
  stemMenu.disabled=true;$('restore').hidden=true;
  $('split').disabled=false;
  $('split').textContent=demucs?'Separate stems':'Split sound';
  $('stemHint').textContent=demucs?'Drums, bass, vocals, guitar, piano and other instruments':
    'Tonal sounds and percussion · Use the self-hosted studio for six stems';
}

function browserSplit(data){
  const worker=new Worker('split.js');
  return new Promise((resolve,reject)=>{
    worker.onmessage=e=>{worker.terminate();resolve(e.data)};
    worker.onerror=()=>{worker.terminate();reject(Error('Browser separation failed. Try the self-hosted studio.'))};
    worker.postMessage(data,[data.buffer]);
  });
}

function chooseStem(id){
  if(!isolated)return;
  stop();
  stemMenu.value=id;selectAudio(id);
  if(id==='mix'){
    buffer=original;loaded=isolated.id;title=isolated.title;
    trim(isolated.start,isolated.end);
  }else{
    const data=isolated.parts[id];
    buffer=new OfflineAudioContext(1,1,48000).createBuffer(1,data.length,48000);
    buffer.copyToChannel(data,0);loaded='custom';title=isolated.title+' · '+stemLabel(id);
    trim(0,buffer.duration);
  }
  $('source').textContent=title;
  $('split').disabled=id!=='mix';
  $('restore').hidden=id==='mix';
  $('stemHint').textContent=id==='mix'?'Adjust the selection to split again, or choose a stem.':
      'The keyboard and export use the highlighted part of this stem.';
}
stemMenu.onchange=()=>chooseStem(stemMenu.value);
$('restore').onclick=()=>chooseStem('mix');
$('split').onclick=()=>separate(false);
async function separate(automatic){
  if(!original||buffer!==original)return;
  if(end-start<.25){$('stemHint').textContent='Select at least 0.25 seconds.';return}
  stop();
  const token=request,a=Math.round(48000*start),b=Math.round(48000*end);
  const state={id:loaded,title,start,end,parts:{}};
  const mix=original.getChannelData(0).slice(a,b);
  $('split').disabled=stemMenu.disabled=true;
  $('split').textContent='Separating…';
  $('stemHint').textContent=demucs?'Running Demucs on the selected audio. This can take several minutes.':'Splitting tonal and percussive content…';
  try{
    if(demucs){
      const block=new Float32Array(2*(b-a));
      for(let i=0;i<2;i++)block.set(channels.getChannelData(i%channels.numberOfChannels).subarray(a,b),i*(b-a));
      const data=await post('/stems',block.buffer);
      if(data.byteLength!==stemNames.length*(b-a)*4)throw Error('Incomplete stem response.');
      stemNames.forEach((name,i)=>state.parts[name]=new Float32Array(data,i*(b-a)*4,b-a));
      state.parts.instrumental=mix.map((x,i)=>x-state.parts.vocals[i]);
    }else{
      [state.parts.harmonic,state.parts.percussion]=await browserSplit(mix);
    }
    if(token!==request)return;
    isolated=state;
    const options=['mix',...Object.keys(state.parts)];
    stemMenu.replaceChildren(...options.map(id=>new Option(stemLabel(id),id)));
    if(automatic){
      $('stemHint').textContent='Choose a suggested part or audition any stem in the menu.';
    }else chooseStem(demucs?'instrumental':'harmonic');
    suggestParts();
    message('Choose a stem and press play to audition it before export.');
  }catch(e){
    if(token===request)$('stemHint').textContent=e.message;
  }finally{
    if(token===request){
      $('split').textContent=demucs?'Separate stems':'Split sound';
      $('split').disabled=buffer!==original;
      stemMenu.disabled=!isolated;
      if(!isolated)suggestParts();
    }
  }
};
