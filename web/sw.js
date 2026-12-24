self.addEventListener('install',()=>self.skipWaiting())
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',e=>{
  if(e.request.mode==='navigate')e.respondWith(fetch(e.request).catch(()=>new Response('<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><body style="background:#101327;color:white;font:18px sans-serif;padding:35px"><h2>Echo</h2><p>暂时无法访问 Echo。请检查网络，稍后重试。</p><a style="color:#bab7ff" href="/">重新连接</a>',{headers:{'Content-Type':'text/html; charset=utf-8'}})))
})
