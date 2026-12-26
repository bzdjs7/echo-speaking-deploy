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
  if(!words.or&&words.ore)words.or=words.ore
  // Reuse the dictionary's contracted endings without guessing did vs would.
  for(const word of ['how','what','where','when','why','who']){
    for(const ending of ["'d","'ll"]){
      const sample=words['we'+ending]
      if(words[word]&&sample&&!words[word+ending]){
        words[word+ending]=[...words[word],sample.at(-1)]
      }
    }
  }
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
// Restore the server's half-precision features for the float32 decoder.
// Lookup keeps this fast on Safari versions without Float16Array.
const half=Float32Array.from({length:65536},(_,n)=>{
  const sign=n&32768?-1:1,exp=(n>>10)&31,fraction=n&1023
  return sign*(exp?(1024+fraction)*2**(exp-25):fraction*2**-24)
})
async function convert(pcm,voice,signal){
  const response=await fetch('/tone',{method:'POST',headers:{'X-Echo':'1','X-Echo-Voice':voice,'X-Echo-Format':'fp16',
    'Content-Type':'application/octet-stream'},body:pcm,signal})
  if(!response.ok)throw Error('tone')
  const raw=await response.arrayBuffer()
  const data=response.headers.get('X-Echo-Format')==='fp16'
    ?Float32Array.from(new Uint16Array(raw),n=>half[n]):new Float32Array(raw)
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
const recent=new Map()
let current=0,controller,queue=Promise.resolve()
async function run({id,text,voice}){
  if(current!==id)return
  controller=new AbortController()
  const parts=tokenize(text)
  const signal=controller.signal
  let next
  // Start the next phrase's base pronunciation while the current one
  // makes its network round trip. Keep just one extra phrase in flight.
  for(let i=0;i<parts.length;i++){
    if(current!==id)return
    const key=voice+':'+parts[i].join(',')
    let audio=recent.get(key)
    if(!audio){
      const pcm=await (next||pronunciation(parts[i]))
      if(current!==id)return
      const converted=convert(pcm,voice,signal)
      next=null
      if(i+1<parts.length&&!recent.has(voice+':'+parts[i+1].join(','))){
        next=pronunciation(parts[i+1])
        next.catch(()=>{})
      }
      const features=await converted
      if(current!==id)return
      audio=await decode(features)
      if(current!==id)return
      if(parts[i].length<=64){
        recent.set(key,audio.slice())
        if(recent.size>20)recent.delete(recent.keys().next().value)
      }
    }else{
      next=null
      audio=audio.slice()
    }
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
