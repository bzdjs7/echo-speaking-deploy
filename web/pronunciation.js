// Run generic pronunciation and decoding in a dedicated worker. Neither
// target speaker embedding is ever downloaded to this device.
import * as ort from '/ort.wasm.min.mjs'
ort.env.wasm.numThreads=1
ort.env.wasm.proxy=false
ort.env.wasm.wasmPaths=new URL('/',self.location.href).href
let base,decoder,style,words
const punctuation={';':1,':':2,',':3,'.':4,'!':5,'?':6}
const report=message=>self.postMessage({message})
async function file(name){
  const r=await fetch('/'+name,{cache:'force-cache'})
  if(!r.ok)throw Error('asset')
  return r
}
async function init(){
  report('正在加载美式发音包 · 1/3')
  const options={executionProviders:['wasm'],enableCpuMemArena:false,enableMemPattern:false}
  base=await ort.InferenceSession.create(new Uint8Array(await (await file('kokoro-v1.onnx')).arrayBuffer()),options)
  report('正在加载语音解码器 · 2/3')
  decoder=await ort.InferenceSession.create(new Uint8Array(await (await file('decoder-v1.onnx')).arrayBuffer()),options)
  report('正在准备美式词典 · 3/3')
  style=new Float32Array(await (await file('af-v1.bin')).arrayBuffer())
  words=await (await file('us-v1.json')).json()
  if(style.length!==511*256||!words.hello)throw Error('assets')
}
function tokenize(text){
  const clean=text.trim().toLowerCase().replace(/[’‘]/g,"'").replace(/[“”"]/g,'').replace(/[—–-]/g,' ')
  if(/[^a-z' ,;:.!?\s]/.test(clean))throw Error('vocabulary')
  const chunks=[],pending=[]
  let count=0
  const flush=()=>{
    if(pending.length)chunks.push(pending.splice(0))
    count=0
  }
  for(const item of clean.match(/[a-z]+(?:'[a-z]+)*|[;,.:!?]/g)||[]){
    if(Object.hasOwn(punctuation,item)){
      if(!count)continue
      pending.push(punctuation[item])
      if(/[.?!;]/.test(item)||count>=5)flush()
    }else{
      if(!Object.hasOwn(words,item))throw Error('vocabulary')
      if(count>=9||pending.length+words[item].length>180)flush()
      if(count)pending.push(16)
      pending.push(...words[item]);count++
    }
  }
  flush()
  if(!chunks.length)throw Error('empty')
  return chunks
}
async function pronunciation(ids){
  const n=ids.length
  const result=await base.run({
    tokens:new ort.Tensor('int64',BigInt64Array.from([0,...ids,0],BigInt),[1,n+2]),
    style:new ort.Tensor('float32',style.slice((n-1)*256,n*256),[1,256]),
    speed:new ort.Tensor('float32',Float32Array.of(1),[1])
  })
  const samples=result.audio.data
  if(samples.length<1024||samples.length>240000||!samples.every(Number.isFinite))throw Error('duration')
  return Int16Array.from(samples,v=>Math.max(-1,Math.min(1,v))*32767)
}
async function convert(pcm,voice,signal){
  const response=await fetch('/tone',{method:'POST',headers:{'X-Echo':'1','X-Echo-Voice':voice,
    'Content-Type':'application/octet-stream'},body:pcm,signal})
  if(!response.ok)throw Error('tone')
  const data=new Float32Array(await response.arrayBuffer())
  if(!data.length||data.length%192)throw Error('shape')
  return data
}
async function decode(data){
  const input=new ort.Tensor('float32',data,[1,192,data.length/192])
  const result=await decoder.run({[decoder.inputNames[0]]:input})
  const samples=result.audio.data
  if(!samples.length||!samples.every(Number.isFinite))throw Error('audio')
  return samples.slice()
}
let current=0,controller,queue=Promise.resolve()
async function run({id,text,voice}){
  if(current!==id)return
  controller=new AbortController()
  const parts=tokenize(text)
  for(let i=0;i<parts.length;i++){
    if(current!==id)return
    const pcm=await pronunciation(parts[i])
    if(current!==id)return
    const features=await convert(pcm,voice,controller.signal)
    if(current!==id)return
    const audio=await decode(features)
    self.postMessage({id,audio},[audio.buffer])
  }
  self.postMessage({id,done:true})
}
self.onmessage=({data})=>{
  if(data.init){
    init().then(()=>self.postMessage({ready:true})).catch(()=>self.postMessage({failed:true}))
    return
  }
  current=data.id
  controller?.abort()
  if(!current)return
  queue=queue.then(()=>run(data)).catch(()=>self.postMessage({id:data.id,error:true}))
}
