const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
let now=1,output,removed=0,prepare,slow=false
class Decoder {
  handlers={}
  on(k,fn){this.handlers[k]=fn}
  acceptWaveformFloat(samples,rate){
    assert.equal(rate,48000)
    this.handlers.partialresult({result:{partial:'test'}})
  }
  retrieveFinalResult(){
    if(!slow)this.handlers.result({result:{text:'test words'}})
  }
  remove(){removed++}
}
class Model {
  ready=true
  KaldiRecognizer=Decoder
  worker={addEventListener(){}}
  on(k,fn){if(k==='load')fn({result:true})}
}
const env=vm.createContext({
  window:{Worker:true,WebAssembly,indexedDB:true,Vosk:{Model}},
  document:{createElement:()=>({}),head:{append:script=>prepare=script.onload()}},
  navigator:{},localStorage:{},performance:{now:()=>now},$:()=>({}),
  state:{public:true},setTimeout,clearTimeout
})
vm.runInContext(fs.readFileSync('web/dictation.js','utf8')+'\n'+fs.readFileSync('web/voice.js','utf8')+
  ';this.d=dictation;this.t=new Talk()',env)
async function run(){
  const {d,t}=env
  d.prepare();await prepare
  t.active=true;t.ctx={sampleRate:48000};t.processor={disconnect(){}}
  const frame=v=>{
    now+=2048/48
    t.processor.onaudioprocess?.({inputBuffer:{getChannelData:()=>new Float32Array(2048).fill(v)}})
  }
  function speak(){
    t.stream={getAudioTracks:()=>[],getTracks:()=>[]}
    output=null
    t.listen(0,x=>output=x,()=>{})
    for(let i=0;i<20;i++)frame(.1)
    for(let i=0;i<18;i++)frame(.001)
    assert.equal(output,null)
    for(let i=0;i<6;i++)frame(.001)
  }
  speak();assert.equal(output.text,'test words');assert.equal(removed,1)
  slow=true;speak();t.stop()
  await new Promise(done=>setTimeout(done,1150))
  assert.equal(output,null);assert.equal(removed,2)
  t.active=true;t.processor={disconnect(){}}
  env.localStorage.echoLocalASR='no'
  speak();assert.ok(output.length>15000&&output.length<19000)
  console.log('PASS: live decoding, stop during finalization, silence cutoff and PCM fallback')
}
run().catch(e=>{console.error(e);process.exitCode=1})
