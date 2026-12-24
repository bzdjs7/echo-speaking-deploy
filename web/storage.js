// Keep a separate copy in each browser. Render's free disk is ephemeral.
const deviceHistory = (() => {
  let db, cache, queue = Promise.resolve()
  async function open() {
    if (db) return db
    db = await new Promise((resolve,reject) => {
      const r = indexedDB.open('EchoPractice',1)
      r.onupgradeneeded = () => r.result.createObjectStore('backups')
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
    return db
  }
  async function load() {
    const store = (await open()).transaction('backups').objectStore('backups')
    return new Promise((resolve,reject) => {
      const r = store.get('current')
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
  }
  async function put(value) {
    const tx = (await open()).transaction('backups','readwrite')
    tx.objectStore('backups').put(value,'current')
    return new Promise((resolve,reject) => {
      tx.oncomplete = resolve
      tx.onabort = tx.onerror = () => reject(tx.error)
    })
  }
  async function sync(s,call) {
    if (!s.public) return s
    if (!cache) {
      try {cache = await load()} catch {notice('设备储存不可用，退出前请导出记录')}
    }
    if (s.fresh && cache?.chats?.length) {
      s = await call('/restore',{id:current(),chats:cache.chats})
      cache = null
    }
    const rows = []
    for (const c of s.chats) {
      const prev = cache?.chats.find(x=>x.id===c.id)
      if (c.id!==s.current && prev) {
        rows.push({...prev,...c})
        continue
      }
      const view = c.id===s.current ? s : await call('/state',{id:c.id})
      let messages = view.messages
      const first = messages[0]?.id
      if (messages.length===60 && prev?.messages.some(m=>m.id===first)) {
        messages = [...prev.messages.filter(m=>m.id<first), ...messages]
      } else if (messages.length===60) {
        let block = messages
        while (block.length===60) {
          block = await call('/history',{id:c.id,before:block[0].id})
          messages = [...block,...messages]
        }
      }
      rows.push({...c,messages,memory:view.memory})
    }
    cache = {chats:rows}
    try {await put(cache)} catch {notice('设备空间不足，请导出记录以免丢失')}
    return s
  }
  function save(s,call) {
    const result = queue.then(()=>sync(s,call))
    queue = result.catch(()=>{})
    return result
  }
  function download() {
    if (!cache) return notice('暂时没有可导出的记录')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([JSON.stringify(cache)],{type:'application/json'}))
    link.download = 'Echo-'+new Date().toISOString().slice(0,10)+'.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  }
  async function importArchive(file,call) {
    await queue
    if (!file || file.size>11900000) throw Error('请选择小于 11 MB 的 Echo 备份')
    if (!cache || cache.chats.length!==3 || cache.chats.some((c,i)=>
        c.messages.length!==1 || c.memory.length || c.patterns.length ||
        c.name!==['Echo','Max','Luna'][i] || c.id!==i+1)) throw Error('已有练习记录，请在新设备或空白浏览器中导入')
    const data=JSON.parse(await file.text())
    if (!Array.isArray(data.chats) || !data.chats.length ||
        data.chats.some(c=>!Array.isArray(c.messages)||!Array.isArray(c.memory))) throw Error('备份格式有误')
    if (!confirm('将备份中的对话和记忆发送到 Echo 服务恢复？会替换当前初始搭档和设置。'))return
    const result=await call('/restore',{id:data.chats[0].id,chats:data.chats})
    cache=null
    await put(data)
    return save(result,call)
  }
  return {save,download,importArchive}
})()
