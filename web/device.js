const deviceVoice=(()=>{
  let worker,ready=false,serial=0,job,label='',show=()=>{}
  function update(text){label=text;show(text)}
  function cancel(){
    if(!job)return
    const current=job
    job=null
    worker?.postMessage({id:0})
    current.reject(Error('已取消'))
  }
  function stop(){
    cancel()
    worker?.terminate()
    worker=null;ready=false
  }
  function failure(){
    if(job){job.reject(Error('设备加速未完成'));job=null}
    stop()
    localStorage.echoDeviceVoice='no'
    update('设备加速未能加载，仍使用原音色 · 点此重试')
  }
  function prepare(){
    if(worker||localStorage.echoDeviceVoice!=='yes')return
    try{
      update('正在准备设备加速…')
      const w=worker=new Worker('/pronunciation.js',{type:'module'})
      w.onerror=e=>{e.preventDefault();if(w===worker)failure()}
      w.onmessage=({data})=>{
        if(worker!==w)return
        if(data.failed)return failure()
        if(data.message)return update(data.message)
        if(data.ready){ready=true;update('设备加速已就绪 · 点击关闭');return}
        if(!job||data.id!==job.id)return
        if(data.audio)return job.deliver(data.audio)
        const current=job
        job=null
        if(data.error)current.reject(Error('当前句子未能加速'))
        else current.resolve({parts:current.count})
      }
      w.postMessage({init:true})
    }catch{failure()}
  }
  function speak(text,voice,enqueue){
    cancel()
    return new Promise((resolve,reject)=>{
      const id=++serial
      let deadline
      function resetDeadline(){
        clearTimeout(deadline)
        deadline=setTimeout(()=>{
          if(job?.id!==id)return
          const timedOut=job
          job=null;worker.postMessage({id:0})
          timedOut.reject(Error('本段合成超时'))
        },30000)
      }
      resetDeadline()
      job={id,count:0,deliver(audio){resetDeadline();this.count++;enqueue(audio,'device')},
        resolve:v=>{clearTimeout(deadline);resolve(v)},reject:e=>{clearTimeout(deadline);reject(e)}}
      worker.postMessage({id,text,voice})
    })
  }
  function settings(button){
    show=text=>button.textContent=text||'开启设备加速 · 首次下载约 215 MB'
    show(label)
    button.onclick=()=>{
      if(worker){
        localStorage.echoDeviceVoice='no'
        stop();update('')
      }else{
        localStorage.echoDeviceVoice='yes';prepare()
      }
    }
  }
  return {prepare,settings,cancel,speak,ready:()=>ready}
})()
