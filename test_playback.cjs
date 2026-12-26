// State and transport tests only. No audio device or model is used.
const assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm')
const nodes=new Map()
const element=k=>{
  if(!nodes.has(k))nodes.set(k,{
    value:'',dataset:{},hidden:false,open:false,setAttribute(){},append(){},
    addEventListener(){},insertAdjacentHTML(){},classList:{toggle(){},remove(){},add(){}}
  })
  return nodes.get(k)
}
const response={public:true,connected:true,current:1,chats:[{name:'Test',id:1,role:'friend',voice:'gpt2',speed:1,patterns:[],done:[]}],messages:[{text:'Test line',id:1,role:'assistant'}]}
let voices=0,custom=0,requests=0,release,complete,sendMore
const synth={getVoices:()=>[],cancel(){},speak(u){voices++;u.onstart();queueMicrotask(u.onend)}}
const context=vm.createContext({
  window:{speechSynthesis:synth,TextDecoder,ReadableStream,addEventListener(){},
    AudioContext:class{
      state='running'
      async decodeAudioData(){return {length:1,duration:1}}
      createBufferSource(){return {connect(){},stop(){},playbackRate:{},start(){custom++;queueMicrotask(this.onended)}}}
    }},
  speechSynthesis:synth,SpeechSynthesisUtterance:class{},TextDecoder,atob,
  document:{body:element('body'),addEventListener(){},querySelector:element,querySelectorAll:()=>[]},
  localStorage:{echoNotice:'1','echoPlayback.1':'fast'},navigator:{},deviceHistory:{save:s=>s},petArt:()=>'',clearTimeout,
  setTimeout:(...args)=>setTimeout(...args).unref(),
  fetch:async(path,options)=>{
    if(path==='/speak'){
      requests++
      if(options.body.includes('streaming')){
        assert.equal(options.headers.Accept,'application/x-ndjson')
        const encode=line=>new TextEncoder().encode(JSON.stringify(line)+'\n')
        return new Response(new ReadableStream({start(c){
          const part=encode({audio:'AAA=',device:'gpu'})
          c.enqueue(part.slice(0,3));c.enqueue(part.slice(3))
          sendMore=()=>{c.enqueue(part);c.enqueue(encode({result:{parts:2}}));c.close()}
        }}),{headers:{'Content-Type':'application/x-ndjson'}})
      }
      return {ok:true,arrayBuffer:()=>new Promise(r=>release=()=>r(new ArrayBuffer(2)))}
    }
    if(path==='/turn'){
      assert.equal(options.headers.Accept,'application/x-ndjson')
      if(options.body.includes('Reference'))assert.equal(options.headers['X-Echo-Playback'],'reference')
      const enc=new TextEncoder()
      return new Response(new ReadableStream({start(c){
        const data=enc.encode('{"en":"How are you?"}\n')
        c.enqueue(data.slice(0,5));c.enqueue(data.slice(5))
        complete=()=>{
          c.enqueue(enc.encode(JSON.stringify({result:{...response,messages:[{role:'assistant',text:'How are you?',id:3}]}})+'\n'))
          c.close()
        }
      }}),{headers:{'Content-Type':'application/x-ndjson'}})
    }
    return {ok:true,json:async()=>response}
  }
})
for(const file of ['voice','app'])vm.runInContext(fs.readFileSync('web/'+file+'.js','utf8'),context)
const tick=()=>new Promise(resolve=>setImmediate(resolve))
const mode=()=>element('body').dataset.mode
;(async()=>{
  await tick()
  assert.equal(mode(),'idle')
  const listen=element('#listen'),toggle=element('#voiceMode')
  listen.onclick();await tick()
  assert.equal(voices,1);assert.equal(requests,0)
  toggle.onclick();listen.onclick();await tick()
  assert.equal(mode(),'loading')
  listen.onclick()
  assert.equal(mode(),'loading')
  assert.equal(requests,1)
  release();await tick()
  assert.equal(custom,1)
  listen.onclick();await tick()
  assert.equal(custom,2);assert.equal(requests,1)
  toggle.onclick()
  const turn=vm.runInContext('submit({text:"Hi"})',context)
  await tick()
  assert.equal(voices,2)
  assert.equal(element('h1').textContent,'How are you?')
  complete();await turn
  assert.equal(voices,2);assert.equal(mode(),'idle')
  toggle.onclick();listen.onclick();await tick()
  assert.equal(mode(),'loading')
  toggle.onclick();await tick()
  assert.equal(voices,3)
  release();await tick()
  assert.equal(custom,2)
  toggle.onclick()
  const customTurn=vm.runInContext('submit({text:"Reference"})',context)
  await tick()
  assert.equal(custom,3,'custom playback should start before the final metadata packet')
  complete();await customTurn
  assert.equal(custom,3,'custom audio must only play once')
  assert.equal(mode(),'idle')
  const streaming=vm.runInContext('say("streaming test")',context)
  await tick()
  assert.equal(custom,4,'first part plays before the stream closes')
  sendMore();await streaming
  assert.equal(custom,5)
  await vm.runInContext('say("streaming test")',context)
  assert.equal(custom,7,'both decoded parts play on replay')
  const interrupted=vm.runInContext('say("streaming interruption")',context)
  await tick()
  assert.equal(custom,8)
  vm.runInContext('stopTalk()',context)
  sendMore();await interrupted;await tick()
  assert.equal(custom,8,'late part must remain silent after stop')
  const before=requests
  const spoken=[]
  context.deviceVoice={ready:()=>true,cancel(){},speak(text,voice,enqueue){
    assert.equal(voice,'gpt2')
    spoken.push(text)
    return new Promise(resolve=>{release=()=>{enqueue(new ArrayBuffer(2),'fixture');resolve({parts:1})}})
  }}
  const quick=vm.runInContext(`playLine("That makes sense. What next?",generation,
    {voice:'gpt2',clips:[{text:'That makes sense.',wav:'AAA='}]})`,context)
  await tick()
  assert.equal(custom,9,'the opening starts while the suffix is still pending')
  assert.deepEqual(spoken,['What next?'])
  release();await quick
  assert.equal(custom,10)
  await vm.runInContext('say("That makes sense. What next?")',context)
  assert.equal(custom,12)
  assert.equal(spoken.length,1,'replay both parts from the same cache entry')
  assert.equal(requests,before)
  console.log('PASS: playback button, repeated tap, cache, early English, switching modes, stale audio suppression')
})().catch(e=>{console.error(e);process.exitCode=1})
