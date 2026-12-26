// 16 kHz mono PCM for Vosk, OpenAI and reference clips.
function pcm16(samples,rate){
  const step=rate/16000, out=new Int16Array(Math.floor(samples.length/step))
  for(let i=0;i<out.length;i++){
    const start=Math.floor(i*step), end=Math.max(start+1,Math.floor((i+1)*step))
    let s=0
    for(let j=start;j<end;j++)s+=samples[j]||0
    out[i]=Math.max(-1,Math.min(1,s/(end-start)))*32767
  }
  return out
}
class Talk {
  ctx=null; stream=null; active=false; token=0; source=null; playing=0
  clips=new Map()
  scheduled=new Set()
  unlock(){
    if(!this.ctx||this.ctx.state==='closed')this.ctx=new (window.AudioContext||window.webkitAudioContext)()
    if(this.ctx.state!='running')this.ctx.resume().catch(()=>{})
    return this.ctx
  }
  cancel(){
    this.playing++
    if(typeof deviceVoice!=='undefined')deviceVoice.cancel()
    window.speechSynthesis?.cancel()
    this.source?.stop();this.source=null
    for(const node of this.scheduled){node.onended=null;node.stop()}
    this.scheduled.clear()
    this.finish?.();this.finish=null;this.utterance=null
  }
  stop(){
    this.token++;this.active=false;this.cancel();clearTimeout(this.timer)
    this.processor?.disconnect();this.input?.disconnect()
    this.stream?.getTracks().forEach(t=>t.stop());this.stream=null
    this.processor=null;this.input=null
  }
  async begin(){
    this.stop()
    if(!navigator.mediaDevices?.getUserMedia)throw Error('麦克风需要在本机或可信的 HTTPS 页面打开')
    const ctx=this.unlock(), token=this.token
    const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
    if(token!==this.token){stream.getTracks().forEach(t=>t.stop());return false}
    this.stream=stream;this.active=true
    stream.getAudioTracks()[0].onended=()=>{if(this.active)stopTalk('麦克风已断开')}
    this.input=ctx.createMediaStreamSource(stream)
    this.processor=ctx.createScriptProcessor(2048,1,1)
    this.input.connect(this.processor);this.processor.connect(ctx.destination)
    return true
  }
  pause(){
    clearTimeout(this.timer)
    this.decoder?.close();this.decoder=null
    if(this.processor)this.processor.onaudioprocess=null
    this.stream?.getAudioTracks().forEach(t=>t.enabled=false)
  }
  listen(seconds,onVoice,onSilence){
    if(!this.active)return
    this.pause()
    const rate=this.ctx.sampleRate
    this.stream.getAudioTracks().forEach(t=>t.enabled=true)
    const cutoff=state.public&&typeof deviceVoice!=='undefined'&&deviceVoice.ready()&&localStorage.echoShortPause!=='no'?600:900
    let chunks=[],start=0,heard=0,voices=0,level=.005
    const token=this.token
    if(seconds)this.timer=setTimeout(()=>{if(!start){this.pause();onSilence()}},seconds*1000)
    this.processor.onaudioprocess=e=>{
      const x=e.inputBuffer.getChannelData(0)
      let sum=0
      for(const a of x)sum+=a*a
      const rms=Math.sqrt(sum/x.length)
      const now=performance.now()
      chunks.push(x.slice())
      if(start)this.decoder?.push(x)
      if(rms>Math.max(.014,level*2.65)){
        voices++
        heard=now
        if(!start&&voices>=3){
          start=now;clearTimeout(this.timer);$('#status').textContent='正在听你说 · 说完自动发送'
          if(state.public){
            this.decoder=dictation.start(rate)
            if(this.decoder)for(const chunk of chunks)this.decoder.push(chunk)
          }
        }
      }else if(!start){
        level=.93*level+.07*Math.min(rms,.027);voices=Math.max(0,voices-1)
      }
      if(!start&&chunks.length>Math.ceil(rate*.52/x.length))chunks.shift()
      if(start&&(now-heard>cutoff||now-start>48000)){
        const decoder=this.decoder
        this.decoder=null;this.pause()
        const send=text=>{
          if(token!==this.token||!this.active)return
          if(text)return onVoice({text})
          const arr=new Float32Array(chunks.length*x.length)
          chunks.forEach((c,i)=>arr.set(c,i*x.length))
          const tail=Math.max(0,Math.floor((now-heard-240)*rate/1000))
          onVoice(pcm16(arr.subarray(0,arr.length-tail),rate))
        }
        if(decoder){
          this.decoder=decoder
          $('#status').textContent='正在确认你说的话…'
          decoder.end(send)
        }else send('')
      }
    }
  }
  clip(ctx,c,text,clips){
    const key=JSON.stringify([c.id,c.voice,text.trim()])
    if(this.clips.has(key))return this.clips.get(key)
    const warmNext=this.active&&typeof dictation!=='undefined'&&dictation.ready()
    const entry={parts:[],listeners:new Set()}
    let decode=Promise.resolve(),count=0
    const enqueue=(data,device)=>{
      count++
      // Decoders can finish out of order. Publish only the contiguous prefix.
      decode=decode.then(async()=>{
        let buffer
        if(device==='device'){
          buffer=ctx.createBuffer(1,data.length,22050)
          buffer.copyToChannel(data,0)
        }else buffer=await ctx.decodeAudioData(data)
        if(!buffer.length||!buffer.duration)throw Error('语音为空，请再点一次喇叭')
        entry.parts.push(buffer)
        for(const listener of entry.listeners)listener(buffer,device)
      })
      decode.catch(()=>{})
    }
    // Keep the full sentence as the replay key. Only synthesize the unsent suffix.
    for(const clip of clips||[]){
      if(!clip.text||!text.startsWith(clip.text)||!clip.wav)break
      if(text.length>clip.text.length&&!/\s/.test(text[clip.text.length]))break
      enqueue(Uint8Array.from(atob(clip.wav),x=>x.charCodeAt(0)).buffer,'quick')
      text=text.slice(clip.text.length).trimStart()
    }
    const prefix=count
    const cloud=()=>request('/speak',{id:c.id,text,voice:c.voice,warmNext},true,event=>{
      if(event.audio)enqueue(Uint8Array.from(atob(event.audio),x=>x.charCodeAt(0)).buffer,event.device)
    })
    const builtIn=['Hey, how’s your day going?','Hey, how was your day?',
      'Hey, where should we go this weekend?','What’s something you learned this week?',
      'Sorry, I missed that. Could you say it again?','Want me to slow down or put that another way?'].includes(text)
    const accelerated=!builtIn&&typeof deviceVoice!=='undefined'&&deviceVoice.ready()
    const render=!text?Promise.resolve({parts:0}):accelerated?deviceVoice.speak(text,c.voice,enqueue).catch(err=>{
      if(count>prefix||err.message==='已取消')throw err
      notice('本句改用服务器合成，仍是 '+c.voice)
      return cloud()
    }):cloud()
    entry.done=render.then(async result=>{
      if(typeof result?.byteLength==='number')enqueue(result,'')
      else if(result?.parts!==count-prefix)throw Error('语音传输中断，请重试')
      await decode
      if(!count)throw Error('没有收到语音')
    }).catch(err=>{
      if(this.clips.get(key)===entry)this.clips.delete(key)
      throw err
    })
    this.clips.set(key,entry)
    if(this.clips.size>12)this.clips.delete(this.clips.keys().next().value)
    return entry
  }
  async playClips(ctx,c,text,id,started,clips){
    const entry=this.clip(ctx,c,text,clips)
    let next=0,index=0,done=false,chain=Promise.resolve(),timer
    const nodes=new Set()
    let finish,fail
    const playback=new Promise((resolve,reject)=>{finish=resolve;fail=reject})
    this.finish=finish
    const schedule=(buffer,device)=>{
      chain=chain.then(async()=>{
        if(id!==this.playing)return
        if(ctx.state!=='running')await Promise.race([ctx.resume().catch(()=>{}),new Promise(r=>setTimeout(r,1200))])
        if(id!==this.playing)return
        if(ctx.state!=='running')throw Error('语音已就绪，请回到前台再点一次播放')
        clearTimeout(timer)
        const node=ctx.createBufferSource()
        node.buffer=buffer;node.playbackRate.value=c.speed
        node.connect(ctx.destination)
        const at=Math.max(ctx.currentTime||0,next)
        next=at+buffer.duration/c.speed
        nodes.add(node);this.scheduled.add(node)
        node.onended=()=>{
          nodes.delete(node);this.scheduled.delete(node)
          if(id!==this.playing||nodes.size)return
          if(done)finish()
          else timer=setTimeout(()=>{if(id===this.playing&&!done&&!nodes.size)started('waiting')},250)
        }
        node.start(at)
        if(nodes.size===1)started(device,index+1)
        index++
      })
      chain.catch(fail)
    }
    entry.listeners.add(schedule)
    for(const buffer of entry.parts)schedule(buffer,'cache')
    entry.done.then(()=>chain).then(()=>{
      done=true
      if(!nodes.size)finish()
    }).catch(fail)
    try{await playback}
    finally{
      clearTimeout(timer)
      entry.listeners.delete(schedule)
      if(this.finish===finish)this.finish=null
      for(const n of nodes){n.onended=null;this.scheduled.delete(n);n.stop()}
    }
  }
  async play(text,c,strict=false,started=()=>{},clips){
    if(!text)return
    this.cancel()
    const id=this.playing
    if(!['lower','system'].includes(c.voice)){
      const ctx=this.unlock()
      try{
        if(['gpt1','gpt2'].includes(c.voice))return await this.playClips(ctx,c,text,id,started,clips)
        const buffer=await ctx.decodeAudioData(await request('/speak',{id:c.id,text},true))
        if(id!==this.playing)return
        // Safari can suspend a context while a long server-side synthesis is
        // pending, even when it was unlocked by the original tap.
        if(ctx.state!=='running')await Promise.race([ctx.resume().catch(()=>{}),new Promise(done=>setTimeout(done,1200))])
        if(id!==this.playing)return
        if(ctx.state!=='running')throw Error('语音已就绪，请回到前台再点一次播放')
        if(!buffer.length||!buffer.duration)throw Error('服务器返回了空语音，请重新试听')
        return await new Promise(resolve=>{
          this.finish=resolve
          const node=this.source=ctx.createBufferSource()
          node.buffer=buffer;node.playbackRate.value=c.speed
          node.connect(ctx.destination);node.onended=resolve;node.start();started()
        })
      }catch(err){if(id!==this.playing)return;if(strict)throw err;notice('所选音色暂不可用，改用系统美音')}
    }
    if(!window.speechSynthesis)throw Error('当前浏览器没有朗读功能，请使用 Safari 或 Edge')
    return new Promise((resolve,reject)=>{
      const u=new SpeechSynthesisUtterance(text)
      this.utterance=u
      const voices=speechSynthesis.getVoices().filter(v=>/^en[-_]US/i.test(v.lang))
      const low=c.voice==='lower'
      const preferred=low?/Alex|David|Guy|Aaron|Daniel|Evan|Tom/i:/Samantha|Aria|Zira|Jenny|Ava|Allison/i
      u.voice=voices.find(v=>v.localService&&preferred.test(v.name))||voices.find(v=>v.localService)||voices.find(v=>preferred.test(v.name))||voices[0]||null
      u.lang='en-US';u.rate=.94*c.speed;u.pitch=low?.83:1.02
      const timeout=()=>{
        if(id!==this.playing)return
        reject(Error('设备未能朗读，请点喇叭重试或检查美式英语语音包'))
        this.cancel()
      }
      let deadline=setTimeout(timeout,3500)
      u.onstart=()=>{
        if(id!==this.playing)return
        clearTimeout(deadline)
        deadline=setTimeout(timeout,Math.max(12000,text.length*160/c.speed))
        started()
      }
      this.finish=u.onend=()=>{clearTimeout(deadline);resolve()}
      u.onerror=()=>{clearTimeout(deadline);id===this.playing?reject(Error('朗读被中断，请点喇叭重试或检查系统语音设置')):resolve()}
      if(speechSynthesis.paused)speechSynthesis.resume()
      speechSynthesis.speak(u)
    })
  }
}
window.speechSynthesis?.getVoices()
