'use strict';
const maxSelection=120;
const engine=document.body.dataset.engine;
const host='http://127.0.0.1:7860/';
const repo='https://github.com/diallo100x/livesynth#web-studio';
const names=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
const note=n=>names[n%12]+(Math.floor(n/12)-1);
const library={
  keyboard_acoustic_004:'Acoustic Piano',mallet_acoustic_056:'Soft Mallets',
  guitar_acoustic_010:'Acoustic Guitar',flute_acoustic_002:'Flute',
  string_acoustic_056:'Bowed Strings',bass_electronic_018:'Electronic Bass'
};
const picker=$('presets');
for(const [key,label] of Object.entries(library))picker.add(new Option(label,key));
for(let i=0;i<128;i++)$('root').add(new Option(note(i),i));
$('root').value=60;
let ctx,buffer,start=0,end=0,base=48,request=0,preview=null,drag=null,loaded='',title='';
const active=new Map(), voices=new Set();
function context(){
  if(!ctx)ctx=new AudioContext();
  if(ctx.state==='suspended')ctx.resume();
  return ctx;
}
function message(t){$('status').textContent=t}
function dialog(title,html){
  $('title').textContent=title;$('body').innerHTML=html;
  if(!$('modal').open)$('modal').showModal();
}
$('close').onclick=()=>$('modal').close();
if(!engine)$('youtube').title='Requires the self-hosted studio';
if(engine){
  $('mode').textContent='Self-hosted';
  $('alternate').textContent='Setup guide';$('alternate').href=repo;
}
const localLink='<p><a href="'+host+'" target="_blank" rel="noopener">Open self-hosted studio</a> · <a href="'+repo+'" target="_blank" rel="noopener">Setup guide</a></p>';
$('mode').onclick=$('about').onclick=()=>dialog('Using LiveSynth',
  '<p>Import up to 96 MB. The studio uses the first two minutes. Choose a suggested stem, listen, then build one instrument at a time. Export the kit before changing recordings. Drag the amber markers to select a clip, set its root note and play the keyboard.</p><p>Export the selected audio as a WAV or map it across the keys as a sampled instrument. Attack and release shape playback. Volume controls monitoring.</p>'+
  (engine?'<p>This server runs on this Mac. YouTube needs yt-dlp and FFmpeg. Neural rendering generates a multisampled instrument from a preset'+(engine==='full'?' or recording.':' here. Install the full Python package for neural cloning of uploaded audio.')+'</p><a href="'+repo+'">Setup guide</a>':
  '<p>Browser studio keeps your recordings on this device. For YouTube and neural rendering, run LiveSynth on your computer and open it there.</p>'+localLink));
function controls(){
  $('aVal').textContent=$('attack').value+' ms';
  $('rVal').textContent=$('release').value+' ms';
  $('vVal').textContent=$('volume').value+'%';
  for(const v of active.values())v.gain.gain.setTargetAtTime(+$('volume').value/100,ctx.currentTime,.02);
}
for(const id of ['attack','release','volume'])$(id).oninput=controls;
controls();
function trim(a,b){
  if(!buffer)return;
  const duration=buffer.duration;
  start=Math.max(0,Math.min(a,duration-.02));
  end=Math.min(duration,Math.max(start+.02,b),start+maxSelection);
  $('start').value=start.toFixed(3);$('end').value=end.toFixed(3);
  $('time').textContent=(end-start).toFixed(2)+' s';
  $('left').style.left=start/duration*100+'%';$('right').style.left=end/duration*100+'%';
  draw();
}
function draw(){
  if(!buffer)return;
  const c=$('wave'),w=c.clientWidth,h=c.clientHeight-21,scale=devicePixelRatio||1;
  c.width=w*scale;c.height=(h+21)*scale;
  const g=c.getContext('2d');g.scale(scale,scale);
  g.fillStyle='#a5bcaf';g.font='12px monospace';
  const ticks=w<540?4:8;
  for(let i=0;i<=ticks;i++){
    let x=i*w/ticks;g.fillStyle='#2a483e';g.fillRect(x,0,1,h);
    g.textAlign=i===0?'left':i===ticks?'right':'center';g.fillStyle='#acc5b8';
    g.fillText((i*buffer.duration/ticks).toFixed(2),x,h+17);
  }
  g.fillStyle='#a7efaf12';
  g.fillRect(w*start/buffer.duration,0,w*(end-start)/buffer.duration,h);
  g.fillStyle='#2a483e';for(let i=1;i<4;i++)g.fillRect(0,h*i/4,w,1);
  const data=buffer.getChannelData(0);
  let peak=.001;
  for(let i=0;i<data.length;i+=3)peak=Math.max(peak,Math.abs(data[i]));
  for(let x=0;x<w;x+=2){
    let p=0;
    for(let i=Math.floor(x*data.length/w);i<Math.min(data.length,(x+2)*data.length/w);i++)p=Math.max(p,Math.abs(data[i]));
    const y=Math.min(h*.48,Math.max(.6,p/peak*h*.47));
    const t=x/w*buffer.duration;g.fillStyle=t<start||t>end?'#58766b':'#a7efaf';
    g.fillRect(x,h/2-y,1.6,2*y);
  }
}
new ResizeObserver(draw).observe($('scope'));
function dragTo(e){
  if(!buffer||!drag)return;
  const r=$('scope').getBoundingClientRect(),t=(e.clientX-r.left)/r.width*buffer.duration;
  if(drag==='start')trim(Math.min(t,end-.02),end);
  else trim(Math.max(start,Math.min(t,buffer.duration)-maxSelection),t);
}
$('scope').onpointerdown=e=>{
  if(!buffer)return;
  stop();const r=$('scope').getBoundingClientRect();
  drag=(e.clientX-r.left)/r.width*buffer.duration<(start+end)/2?'start':'end';
  $('scope').setPointerCapture(e.pointerId);dragTo(e);
};
$('scope').onpointermove=dragTo;
$('scope').onlostpointercapture=()=>drag=null;
$('reset').onclick=()=>{stop();trim(0,maxSelection)};
$('start').onchange=()=>{stop();trim(+$('start').value,end)};
$('end').onchange=()=>{stop();trim(start,+$('end').value)};
function stop(){
  for(const v of voices)v.src.stop();
  voices.clear();
  active.clear();preview=null;$('cursor').style.display='none';$('play').textContent='▶';
  document.querySelectorAll('.on').forEach(k=>k.classList.remove('on'));
}
$('stop').onclick=stop;
function trigger(key,n,el){
  if(!buffer||active.has(key))return;
  const ac=context(),src=ac.createBufferSource(),gain=ac.createGain(),t=ac.currentTime;
  const instrument=key!=='preview'&&currentKit();
  const zone=instrument&&zoneFor(instrument,n);
  if(instrument&&!zone)return;
  if(zone){
    src.buffer=ac.createBuffer(1,zone.samples.length,48000);
    src.buffer.copyToChannel(zone.samples,0);
  }else src.buffer=buffer;
  src.playbackRate.value=2**((n-(zone?zone.root:Number($('root').value)))/12);
  src.connect(gain).connect(ac.destination);
  gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(+$('volume').value/100,t+Number($('attack').value)/1000);
  const v={src,gain,el,t};voices.add(v);active.set(key,v);el?.classList.add('on');
  src.onended=()=>{
    voices.delete(v);
    if(active.get(key)===v){active.delete(key);el?.classList.remove('on')}
    if(preview===v){preview=null;$('play').textContent='▶';$('cursor').style.display='none'}
  };
  if(zone)src.start(t);else src.start(t,start,end-start);return v;
}
function release(key){
  const v=active.get(key);if(!v)return;
  const t=ctx.currentTime,r=Number($('release').value)/1000;
  v.el?.classList.remove('on');if(v.gain.gain.cancelAndHoldAtTime)v.gain.gain.cancelAndHoldAtTime(t);
  else v.gain.gain.cancelScheduledValues(t);
  v.gain.gain.setTargetAtTime(0,t,r/5);v.src.stop(t+r);active.delete(key);
}
$('play').onclick=()=>{
  if(preview){stop();return}
  preview=trigger('preview',+$('root').value);if(!preview)return;
  $('play').textContent='Ⅱ';
  function frame(){
    if(!preview)return;
    $('cursor').style.display='block';
    $('cursor').style.left=Math.min(end,start+ctx.currentTime-preview.t)/buffer.duration*100+'%';
    requestAnimationFrame(frame);
  } frame();
};
const letters='awsedftgyhujkolp;';
function keyboard(){
  stop();const octaves=innerWidth<680?2:3;
  const count=octaves*7;let white=0;
  $('keys').replaceChildren();
  base=Math.max(0,Math.min(base,84));
  $('octave').textContent=note(base)+' – '+note(base+12*octaves-1);
  for(let i=0;i<12*octaves;i++){
    const key=document.createElement('button'),n=base+i,black=names[i%12].includes('♯');
    key.id='key'+i;key.setAttribute('aria-label',note(n));key.title=note(n);
    if(black){key.className='black';key.style.width=63/count+'%';key.style.left=white*100/count+'%'}else white++;
    key.textContent=letters[i]?.toUpperCase()||((n%12===0)?note(n):'');
    key.onpointerdown=e=>{key.setPointerCapture(e.pointerId);trigger(e.pointerId,n,key)};
    key.onlostpointercapture=e=>release(e.pointerId);
    key.onclick=e=>{if(e.detail===0){trigger('tap',n,key);setTimeout(()=>release('tap'),400)}};
    if(currentKit()){
      const z=zoneFor(currentKit(),n);
      key.disabled=!z;
      if(z){
        key.title+=' · '+z.kind+' · '+(z.synthetic?'blended':'sampled')+' '+note(z.root);
        if(n===z.root)key.classList.add(z.synthetic?'blend':'recorded');
      }
    }
    $('keys').append(key);
  }
  $('up').disabled=base>=84;$('down').disabled=base<=0;
}
$('up').onclick=()=>{base+=12;keyboard()};$('down').onclick=()=>{base-=12;keyboard()};
keyboard();matchMedia('(max-width:679px)').onchange=keyboard;
window.onkeydown=e=>{
  if(e.repeat||e.metaKey||e.altKey||e.ctrlKey||$('modal').open||/INPUT|SELECT/.test(e.target.tagName))return;
  const i=letters.indexOf(e.key.toLowerCase());if(i>=0)trigger(i,base+i,$('key'+i));
};
window.onkeyup=e=>release(letters.indexOf(e.key.toLowerCase()));window.onblur=stop;
async function load(promise,name,id='custom'){
  const token=++request;stop();$('split').disabled=stemMenu.disabled=true;message('Loading sound…');
  try{
    const raw=await promise;
    if(raw.byteLength>96000000)throw Error('Choose a file under 96 MB.');
    const offline=new OfflineAudioContext(1,1,48000);
    const audio=await offline.decodeAudioData(raw);
    if(token!==request)return;
    if(audio.duration<.02)throw Error('Choose a longer clip.');
    const length=Math.min(audio.length,48000*maxSelection);
    buffer=offline.createBuffer(1,length,48000);
    const dest=buffer.getChannelData(0);
    for(let c=0;c<audio.numberOfChannels;c++){
      const data=audio.getChannelData(c);
      for(let j=0;j<length;j++)dest[j]+=data[j]/audio.numberOfChannels;
    }
    resetIsolation(buffer,audio);
    loaded=id;title=name;
    if(id==='custom'){
      picker.querySelector('[value=custom]')?.remove();
      picker.add(new Option(name,'custom'));
    }else picker.querySelector('[value=custom]')?.remove();
    picker.value=id;$('root').value=60;
    $('source').textContent=name;$('sampleInfo').textContent='48 kHz · Mono';
    trim(0,maxSelection);resetKit();
    if(id==='custom'&&$('auto').checked&&end>=.25)separate(true);
    message(audio.duration>120?'Loaded the first two minutes.':'');
  }catch(e){if(token===request){picker.value=isolated?.id||loaded;$('split').disabled=!buffer||buffer!==original;stemMenu.disabled=!isolated;message(e.message)}}
}
picker.onchange=()=>{const id=picker.value;if(library[id])load(fetch(id+'.wav').then(r=>r.arrayBuffer()),library[id],id)};
picker.onchange();
$('upload').onclick=()=>$('file').click();
function upload(file){
  if(!file)return;
  if(file.size>96000000)return message('Choose a file under 96 MB.');
  load(file.arrayBuffer(),file.name.replace(/\.[^.]+$/,''));
}
$('file').onchange=e=>{upload(e.target.files[0]);e.target.value=''};
document.ondragover=e=>e.preventDefault();
document.ondrop=e=>{e.preventDefault();upload(e.dataTransfer.files[0])};
async function post(route,body,headers={}){
  const res=await fetch(route,{method:'POST',headers:{'X-LiveSynth':'1',...headers},body});
  if(!res.ok)throw Error((await res.text()).slice(0,500));
  return res.arrayBuffer();
}
$('youtube').onclick=()=>{
  if(!engine)return dialog('YouTube import','<p>YouTube clips need the self-hosted server. Start it on your computer and open the local studio there. You can also import an audio file here.</p>'+localLink);
  dialog('Import from YouTube','<form id="yt"><label>Video link<input id="url" type="url" required placeholder="https://youtu.be/…"></label><label>Start in seconds<input id="offset" type="number" value="0" min="0" step=".01" required></label><small>Use a video you have permission to sample. Up to 120 seconds will be imported.</small><button class="primary">Import clip</button></form>');
  $('yt').onsubmit=e=>{
    e.preventDefault();const url=$('url').value,start=+$('offset').value;
    $('modal').close();load(post('/youtube',JSON.stringify({url,start})),'YouTube clip');
  };
};
$('save').onclick=()=>{
  if(!buffer)return message('Load a sample first.');
  stop();
  if(currentKit())return exportKit([currentKit()]);
  const canRender=engine&&(loaded!=='custom'||engine==='full');
  dialog('Export instrument','<form id="exportForm"><label>File name<input required id="name" maxlength="60"></label>'+
    '<label>Format<select id="format"><option value="sf2">SoundFont (.sf2)</option><option value="sfz">SFZ + WAV (.zip)</option><option value="dna.json">DNA Reflection (.dna.json)</option><option value="playable.json">DNA Playable Comparison (.playable.json)</option><option value="wav">Selected audio (.wav)</option></select></label>'+
    (canRender?'<label id="renderLabel"><input type="checkbox" id="neural"> Neural multisample render</label><label id="loopLabel" style="display:none"><input type="checkbox" id="loop"> Sustain loops</label>':'')+
    '<small id="description"></small><button class="primary">Download</button></form>');
  $('name').value=title;
  const form=$('exportForm');
  form.onchange=()=>{
    const fmt=$('format').value, neural=fmt!=='wav'&&$('neural')?.checked;
    if(canRender){
      $('renderLabel').style.display=fmt==='wav'?'none':'block';
      $('loopLabel').style.display=neural&&fmt.startsWith('sf')?'block':'none';
    }
    const overLimit=fmt==='playable.json'&&!neural&&end-start>15;
    form.querySelector('button').disabled=overLimit;
    $('description').textContent=overLimit?'DNA Playable accepts up to 15 seconds per sample. Shorten the selection or choose WAV, SFZ or SF2 for the full clip.':fmt==='wav'?'The selected mono recording at 48 kHz.':neural?
      'Render C3 to C6 from '+(loaded==='custom'?'the loudest 10 seconds of the selected clip':'the original preset')+'. Uses the model’s envelope. This may take several minutes.':
      'One sample at '+note(+$('root').value)+' with the current attack and release.'+(fmt.endsWith('json')?' DNA uses one harmonic anchor.':'')+
      (engine==='preset'&&loaded==='custom'?' Full encoder dependencies are required for neural cloning.':'');
  };
  form.onchange();
  form.onsubmit=async e=>{
    e.preventDefault();
    const fmt=$('format').value,name=$('name').value.trim().replace(/[^a-zA-Z0-9 ._-]/g,'_')||'Instrument';
    const neural=fmt!=='wav'&&$('neural')?.checked;
    if(!neural&&fmt==='playable.json'&&end-start>15)return message('DNA Playable supports 15 seconds per sample.');
    const rate=buffer.sampleRate, samples=buffer.getChannelData(0).slice(Math.round(start*rate),Math.round(end*rate));
    const root=+$('root').value,a=+$('attack').value/1000,r=+$('release').value/1000;
    const loop=!!$('loop')?.checked;
    $('modal').close();$('save').disabled=true;
    try{
      let data;
      if(neural){
        message('Rendering multisamples… Keep this tab open.');
        data=await post('/render',samples.buffer,{'X-Preset':loaded==='custom'?'':loaded,'X-Format':fmt,'X-Sustain':loop?'1':'0'});
      }else if(fmt==='wav')data=waveFile(samples,rate);
      else if(fmt==='sfz')data=sfzZip(samples,rate,root,a,r);
      else if(fmt==='sf2')data=soundFont(samples,rate,name,root,a,r);
      else data=dnaFile(samples,rate,name,root,a,r,fmt==='playable.json');
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}));
      link.download=name+'.'+(fmt==='sfz'?'zip':fmt);
      document.body.appendChild(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),60000);
      message('Download prepared · '+link.download);
    }catch(error){message(error.message)}
    finally{$('save').disabled=false}
  };
};
