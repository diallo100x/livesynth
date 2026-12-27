'use strict';
const bank=$('bank'),parts=[];
let estimateResult=null,analysisWorker,buildWorker;
const currentKit=()=>bank.value===''?null:parts[+bank.value];
const zoneFor=(inst,n)=>inst.zones.find(z=>n>=z.lo&&n<=z.hi&&+$('velocity').value>=z.vl&&+$('velocity').value<=z.vh);

function processSelection(mode,done){
  const worker=new Worker('analysis.js');
  const samples=buffer.getChannelData(0).slice(Math.round(start*48000),Math.round(end*48000));
  worker.onmessage=e=>{worker.terminate();done(e.data)};
  worker.onerror=()=>{worker.terminate();done({error:'Audio analysis failed. Reload the page and try again.'})};
  worker.postMessage({mode,samples},[samples.buffer]);
  return worker;
}
function resetKit(){
  buildWorker?.terminate();$('build').disabled=false;
  estimateResult=null;parts.length=0;bank.length=1;$('bundle').hidden=true;
  $('suggest').replaceChildren();selectAudio('mix');$('analyze').click();
}
function selectAudio(id){
  bank.value='';$('part').value=['drums','percussion'].includes(id)?'drums':'notes';
  showMap();
}
$('analyze').onclick=()=>{
  if(!buffer)return;
  const source=stemMenu.value;
  analysisWorker?.terminate();$('analysis').textContent='Analyzing…';
  analysisWorker=processSelection(null,result=>{
    if(result.error){$('analysis').textContent=result.error;return}
    estimateResult=result;
    const {key,bpm}=result;
    $('analysis').textContent=stemLabel(source)+' · '+(key?names[key.k]+' '+key.mode:'Key uncertain')+
      ' · '+(bpm?'≈ '+bpm+' BPM':'Tempo uncertain');
    suggestParts();
  });
};
function suggestParts(){
  const area=$('suggest');area.replaceChildren();
  if(!isolated){
    const r=estimateResult;
    const hints=[r?.bass&&'low end',r?.tonal&&'pitched sounds',r?.hits>=3&&'transients'].filter(Boolean);
    area.textContent=(hints.length?'Possible parts · '+hints.join(', ')+'. ':'')+
      ($('split').disabled?'Detecting stems…':'Separate the mix to see suggested instruments or build directly from the selection.');
    return;
  }
  const levels=Object.entries(isolated.parts).filter(([id])=>id!=='instrumental')
    .map(([id,x])=>[id,Math.sqrt(x.reduce((s,v)=>s+v*v,0)/x.length)]).sort((a,b)=>b[1]-a[1]);
  area.textContent='Suggested template';
  for(const [id,level] of levels){
    if(level<Math.max(.00005,levels[0][1]*.045))continue;
    function offer(name,mode){
      const button=document.createElement('button');button.textContent=name;
      button.onclick=()=>{chooseStem(id);if(mode)$('part').value=mode};
      area.append(button);
    }
    offer(stemLabel(id));
    if(id==='vocals'){offer('Low vocal notes','low');offer('High vocal notes','high')}
  }
  if(!area.children.length)area.textContent='No strong stems found. Try another selection.';
}
$('build').onclick=()=>{
  if(!buffer)return;
  const offset=stemMenu.value==='mix'?0:isolated.start;
  const source=stemMenu.value,mode=$('part').value,selection=[offset+start,offset+end];
  const name=(source==='mix'?title:stemLabel(source)).replace(/[^a-zA-Z0-9_-]+/g,'_').slice(0,32)||'Instrument';
  $('build').disabled=true;$('report').textContent='Finding clear notes and mapping layers…';
  buildWorker=processSelection(mode,zones=>{
    $('build').disabled=false;
    if(zones.error){$('report').textContent=zones.error;return}
    const label=name+'_'+mode+'_'+(parts.length+1);
    parts.push({name:label,source,mode,selection,zones});
    bank.add(new Option(label,parts.length-1));bank.value=parts.length-1;
    $('bundle').hidden=parts.length<2;showMap();
  });
};
function showMap(){
  const inst=currentKit();$('root').disabled=!!inst;
  if(inst){
    const z=inst.zones,blended=z.filter(v=>v.synthetic).length;
    base=Math.floor(z[0].root/12)*12;
    const detail=inst.mode==='drums'?'Estimated hits · C2 kick, D2 snare, F♯2 hat.':
      note(z[0].root)+' – '+note(z.at(-1).root)+' · '+(z.length-blended)+' sampled (green) · '+blended+' blended (gold).';
    $('report').textContent=detail+' Layers · '+[...new Set(z.map(v=>v.kind))].join(', ')+'. Change velocity to audition.';
  }else $('report').textContent='Build one part at a time. Low and high ranges filter notes within a stem. Export before changing recordings.';
  keyboard();
}
bank.onchange=showMap;
$('velocity').oninput=()=>{$('vel').textContent=$('velocity').value;if(currentKit())keyboard()};
$('bundle').onclick=()=>exportKit(parts);
function exportKit(list){
  stop();
  dialog(list.length>1?'Export song kit':'Export mapped instrument',
    '<form id="mapped"><label>Format<select id="target"><option value="sf2">SoundFont (.sf2)</option><option value="sfz">SFZ + WAV (.zip)</option><option value="dna">Instrument DNA (.playable.json)</option></select></label>'+
    '<small>SF2 and SFZ use velocity layers. DNA uses named articulations and nearest-note playback. Multiple instruments download together as a ZIP.</small><button class="primary">Download</button></form>');
  $('mapped').onsubmit=e=>{
    e.preventDefault();
    const fmt=$('target').value,a=+$('attack').value/1000,r=+$('release').value/1000;
    try{
      const files=list.flatMap(inst=>mappedFiles(inst,fmt,a,r));
      if(list.length>1){
        const instruments=list.map(({zones,...info})=>({...info,zones:zones.map(({samples,...z})=>z)}));
        files.push(['kit.json',bytes(JSON.stringify({analysis:estimateResult,instruments},null,2))]);
      }
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([files.length===1?files[0][1]:zipFiles(files)]));
      link.download=files.length===1?files[0][0]:(list.length>1?'Song-kit':list[0].name)+'.zip';
      document.body.append(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),60000);
      $('modal').close();message('Download prepared · '+link.download);
    }catch(error){$('modal').close();message(error.message)}
  };
}
