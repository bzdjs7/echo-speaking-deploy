// One shared acoustic model. Each utterance has its own worker-side decoder.
const dictation=(()=>{
  let model,loading
  function enabled(){
    return !!(window.Worker&&window.WebAssembly&&window.indexedDB)&&
      (localStorage.echoLocalASR==='yes'||(!navigator.connection?.saveData&&localStorage.echoLocalASR!=='no'))
  }
  function prepare(){
    if(!enabled()||loading||model)return
    loading=true
    const script=document.createElement('script')
    script.src='/vosk-0.0.8.js'
    script.onload=async()=>{
      try{
        const instance=new window.Vosk.Model('/english-015.tar.gz',-1)
        await new Promise((ok,fail)=>{
          instance.on('load',e=>e.result?ok():fail())
          instance.on('error',fail)
          instance.worker.addEventListener('error',fail,{once:true})
        })
        if(enabled())model=instance
        else instance.terminate()
      }catch{}finally{loading=false}
    }
    script.onerror=()=>{loading=false}
    document.head.append(script)
  }
  function configure(on){
    localStorage.echoLocalASR=on?'yes':'no'
    if(!on&&model){model.terminate();model=null}
  }
  function start(rate){
    if(!enabled()||!model?.ready)return null
    let rec
    try{rec=new model.KaldiRecognizer(rate)}catch{return null}
    let sent=0,received=0,done=false,final=false,deliver,timeout
    const parts=[]
    function close(){
      if(done)return
      done=true;clearTimeout(timeout)
      try{rec.remove()}catch{}
    }
    function finish(text){
      if(done)return
      close()
      deliver?.(text)
    }
    function receive(message){
      if(done)return
      received++
      const result=message.result||{}
      if(result.text)parts.push(result.text)
      if(final&&received>sent)finish(parts.join(' ').trim())
      else if(!final&&result.partial)$('#status').textContent=result.partial.slice(-65)
    }
    rec.on('result',receive)
    rec.on('partialresult',receive)
    rec.on('error',()=>finish(''))
    return {
      close,
      push(samples){
        if(done||final)return
        try{sent++;rec.acceptWaveformFloat(samples,rate)}catch{finish('')}
      },
      end(callback){
        if(done)return callback('')
        final=true;deliver=callback
        timeout=setTimeout(()=>finish(''),1100)
        try{rec.retrieveFinalResult()}catch{finish('')}
      }
    }
  }
  return {enabled,prepare,configure,start,ready:()=>!!model?.ready&&enabled()}
})()
