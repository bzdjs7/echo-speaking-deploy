const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
let worker
const context=vm.createContext({localStorage:{},clearTimeout,setTimeout,Worker:class{
  constructor(){worker=this}
  postMessage(data){this.latest=data}
  send(data){this.onmessage({data})}
  terminate(){}
}})
const client=vm.runInContext(fs.readFileSync('web/device.js','utf8')+'\ndeviceVoice',context)
const button={}
;(async()=>{
  client.settings(button)
  assert.equal(worker,undefined)
  button.onclick()
  assert.equal(worker.latest.init,true)
  worker.send({ready:true})
  assert(client.ready())
  const delivered=[]
  const result=client.speak('Test','gpt2',v=>delivered.push(v))
  const {id,voice}=worker.latest
  assert.equal(voice,'gpt2')
  worker.send({id,audio:'part one'})
  assert.deepEqual(delivered,['part one'])
  worker.send({id,done:true})
  assert.equal((await result).parts,1)
  const stale=client.speak('Stop','gpt1',v=>delivered.push(v))
  client.cancel()
  worker.send({id:id+1,audio:'late'})
  await assert.rejects(stale,/已取消/)
  assert.equal(delivered.length,1)
  button.onclick()
  assert.equal(client.ready(),false)
  console.log('PASS device opt-in, first part, selected voice, cancellation, opt-out')
})().catch(e=>{console.error(e);process.exitCode=1})
if(fs.existsSync('models/us-v1.json')){
  const source=fs.readFileSync('web/pronunciation.js','utf8')
  const tokenize=vm.runInNewContext(source.slice(source.indexOf('const punctuation'),source.indexOf('async function pronunciation'))+'\ntokenize',
    {words:JSON.parse(fs.readFileSync('models/us-v1.json'))})
  const parts=tokenize('Glad you’re doing fine. What’s been the nicest part of your day?')
  assert.equal(parts.length,2)
  assert.equal(parts[0].at(-1),4)
  assert.equal(parts[1].at(-1),6)
  assert.throws(()=>tokenize('UnknownWordXyz!'))
  console.log('PASS device English tokenizer and contraction handling')
}
