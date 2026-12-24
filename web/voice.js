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
  unlock(){
    if(!this.ctx)this.ctx=new (window.AudioContext||window.webkitAudioContext)()
    if(this.ctx.state!='running')this.ctx.resume()
    return this.ctx
  }
  cancel(){
    this.playing++
    window.speechSynthesis?.cancel()
    this.source?.stop();this.source=null
    this.finish?.()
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
    if(this.processor)this.processor.onaudioprocess=null
    this.stream?.getAudioTracks().forEach(t=>t.enabled=false)
  }
  listen(seconds,onVoice,onSilence){
    if(!this.active)return
    this.pause()
    const rate=this.ctx.sampleRate
    this.stream.getAudioTracks().forEach(t=>t.enabled=true)
    let chunks=[],start=0,heard=0,voices=0,level=.005
    if(seconds)this.timer=setTimeout(()=>{if(!start){this.pause();onSilence()}},seconds*1000)
    this.processor.onaudioprocess=e=>{
      const x=e.inputBuffer.getChannelData(0)
      let sum=0
      for(const a of x)sum+=a*a
      const rms=Math.sqrt(sum/x.length)
      const now=performance.now()
      chunks.push(x.slice())
      if(rms>Math.max(.014,level*2.65)){
        voices++
        heard=now
        if(!start&&voices>=3){start=now;clearTimeout(this.timer);$('#status').textContent='正在听你说 · 说完自动发送'}
      }else if(!start){
        level=.93*level+.07*Math.min(rms,.027);voices=Math.max(0,voices-1)
      }
      if(!start&&chunks.length>Math.ceil(rate*.52/x.length))chunks.shift()
      if(start&&(now-heard>1550||now-start>48000)){
        this.pause()
        const arr=new Float32Array(chunks.length*x.length)
        chunks.forEach((c,i)=>arr.set(c,i*x.length))
        onVoice(pcm16(arr,rate))
      }
    }
  }
  async play(text,c,strict=false){
    if(!text)return
    this.cancel()
    const id=this.playing
    const ctx=this.unlock()
    if(!['lower','system'].includes(c.voice)){
      try{
        const data=await request('/speak',{id:c.id,text,...(['gpt1','gpt2'].includes(c.voice)?{voice:c.voice}:{})},true)
        const buffer=await ctx.decodeAudioData(data)
        if(id!==this.playing)return
        return await new Promise(resolve=>{
          this.finish=resolve
          const node=this.source=ctx.createBufferSource()
          node.buffer=buffer;node.playbackRate.value=c.speed
          node.connect(ctx.destination);node.onended=resolve;node.start()
        })
      }catch(err){if(id!==this.playing)return;if(strict)throw err;notice('所选音色暂不可用，改用系统美音')}
    }
    if(!window.speechSynthesis)throw Error('当前浏览器没有朗读功能，请使用 Safari 或 Edge')
    return new Promise((resolve,reject)=>{
      const u=new SpeechSynthesisUtterance(text)
      const voices=speechSynthesis.getVoices().filter(v=>/^en[-_]US/i.test(v.lang))
      const low=c.voice==='lower'
      const preferred=low?/Alex|David|Guy|Aaron|Daniel|Evan|Tom/i:/Samantha|Aria|Zira|Jenny|Ava|Allison/i
      u.voice=voices.find(v=>preferred.test(v.name))||voices[0]||null
      u.lang='en-US';u.rate=.94*c.speed;u.pitch=low?.83:1.02
      const deadline=setTimeout(()=>{
        if(id===this.playing){this.cancel();notice('朗读超时，请检查系统语音设置')}
      },Math.max(12000,text.length*160/c.speed))
      this.finish=u.onend=()=>{clearTimeout(deadline);resolve()}
      u.onerror=()=>{clearTimeout(deadline);id===this.playing?reject(Error('朗读失败，请检查系统美式英语语音包')):resolve()}
      if(speechSynthesis.paused)speechSynthesis.resume()
      speechSynthesis.speak(u)
    })
  }
}
window.speechSynthesis?.getVoices()
