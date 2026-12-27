// Run with node tests/kit.cjs [optional external output directory].
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const run=file=>vm.runInThisContext(fs.readFileSync(__dirname+'/../src/livesynth/web/'+file,'utf8'));
global.self=global;
global.importScripts=run;
run('analysis.js');run('formats.js');
const signal=new Float32Array(48000*120);
function tone(start,pitch,duration,amp){
  for(let i=0;i<duration*48000;i++)
    signal[48000*start+i]=amp*Math.sin(2*Math.PI*440*2**((pitch-69)/12)*i/48000);
}
assert.equal(estimate(signal).key,null);
assert.throws(()=>build(signal,'notes'),/No clear/);
for(let i=0;i<240;i++)tone(i/2,[60,64,67,60][i%4],.36,.4);
const result=estimate(signal);
assert.equal(result.bpm,120);
assert.equal(result.key.k,0);
assert.equal(result.key.mode,'major');
const mapped=build(signal,'notes');
assert.deepEqual(mapped.map(z=>z.root),[60,61,62,63,64,65,66,67]);
assert.ok(mapped[2].synthetic);
assert.ok(Math.abs(pitch(reduceRate(mapped[2].samples),100)-62)<.1);
assert.throws(()=>build(signal,'low'),/No clear/);
signal.fill(0);
tone(0,60,.4,.35);tone(.5,64,.4,.4);
tone(1,60,.16,.28);tone(1.5,64,.16,.3);
tone(2,60,.38,.8);tone(2.5,64,.38,.8);
const zones=build(signal.subarray(0,144000),'notes');
assert.equal(zones.length,15);
for(let i=1;i<=127;i++)for(let n=0;n<128;n++)
  assert.equal(zones.filter(z=>z.lo<=n&&n<=z.hi&&z.vl<=i&&i<=z.vh).length,1);
const hits=build(signal.subarray(0,144000),'drums');
assert.ok(hits.every(z=>z.lo===z.hi&&[36,38,42].includes(z.root)));
for(const fmt of ['sf2','sfz','dna']){
  const files=mappedFiles({zones,name:'Fixture'},fmt,.005,.25);
  if(fmt==='dna'){
    const obj=JSON.parse(new TextDecoder().decode(files[0][1]));
    assert.equal(obj.audio.length,5);assert.equal(obj.audioLayers.length,10);
    assert.ok(obj.audio.every(s=>s.channels[0].length));
  }
  if(process.argv[2])fs.writeFileSync(process.argv[2]+'/'+(files.length===1?files[0][0]:'Fixture.zip'),
    files.length===1?files[0][1]:zipFiles(files));
}
