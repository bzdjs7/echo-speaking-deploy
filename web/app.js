const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)]
const paths={
loading:'M20 12a8 8 0 1 1-8-8',
panel:'M4 4h16q1 0 1 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 1-2M9 4v16',
plus:'M5 12h14M12 5v14',search:'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0M15.5 15.5 21 21',
brain:'M12 6a3 3 0 0 0-6-.2A4 4 0 0 0 4 12a4 4 0 0 0 2 6 3 3 0 0 0 6 0V6a3 3 0 0 1 6-.2 4 4 0 0 1 2 6.2 4 4 0 0 1-2 6 3 3 0 0 1-6 0M6 6q0 3 2 3M4 12q2-1 3 1M18 6q0 3-2 3m4 3q-2-1-3 1M9 16q3-1 3-4 0 3 3 4',
phone:'M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2M11 18h2',
gear:'M10 2h4l.6 2.4 2 .9 2.4-.9 2 3.4-1.8 1.8v4.8l1.8 1.8-2 3.4-2.4-.9-2 .9L14 22h-4l-.6-2.4-2-.9-2.4.9-2-3.4 1.8-1.8V9.6L3 7.8l2-3.4 2.4.9 2-.9L10 2ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
down:'m6 9 6 6 6-6',target:'M20.5 10a9 9 0 1 1-6.5-6.5M17 12a5 5 0 1 1-5-5m0 5 6-6m0 0V3l3-1v4h-3',
history:'M3 5v5h5M3.7 9a9 9 0 1 1 .5 7M12 7v5l3 2',tune:'M4 7h5m4 0h7M4 17h9m4 0h3M13 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
wave:'M3 10v4m4-8v12m5-16v20m5-15v10m4-7v4',
volume:'m3 9 4 0 5-4v14l-5-4H3ZM16 8q4 4 0 8m3-11q7 7 0 14',
lang:'M3 6h12M9 3v3M12 6q-1 8-9 11M6 10q2 4 6 5m0 6 5-12 5 12m-8-4h6',
keyboard:'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2M6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M6 12h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M8 15.5h8',
mic:'M9 5a3 3 0 1 1 6 0v7a3 3 0 1 1-6 0ZM5 11v1a7 7 0 0 0 14 0v-1m-7 8v3m-3 0h6',
stop:'M8 6h8q2 0 2 2v8q0 2-2 2H8q-2 0-2-2V8q0-2 2-2Z',
bulb:'M9 17c0-3-4-3-4-8a7 7 0 1 1 14 0c0 5-4 5-4 8h-6Zm1 4h4',close:'M6 6l12 12M6 18 18 6',up:'M12 20V4m-7 7 7-7 7 7',
dots:'M5 12h.2m6.8 0h.2m6.8 0h.2'
}
const icon=t=>'<svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" stroke-width="'+(t==='dots'?3:1.8)+'" stroke-linecap="round" stroke-linejoin="round" fill="'+(t==='stop'?'currentColor':'none')+'" aria-hidden="true"><path d="'+paths[t]+'"/></svg>'
$$('[data-i]').forEach(el=>{el.innerHTML=icon(el.dataset.i);if(el.title)el.setAttribute('aria-label',el.title)})
const escapeHtml=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))
const E=escapeHtml
for(let i=0;i<23;i++)$('#twinkles').insertAdjacentHTML('beforeend','<em style="left:'+((i*37+7)%98)+'%;top:'+((i*53+21)%57)+'%;animation-delay:-'+i*.73+'s"></em>')
$$('.sound').forEach(el=>el.innerHTML=[7,16,30,19,41,27,13,20,8,4].map((n,i)=>'<span style="--size:'+n+'px;--delay:-'+i*.16+'s"></span>').join(''))
const dialog=$('dialog'),box=$('#body'),talk=new Talk()
dialog.addEventListener('close',()=>talk.cancel())
let state,chat,last,mode='idle',view=0,timer,screen='',pending=new Set(),generation=0
const current=()=>Number(localStorage.echoChat)||1

function notice(s){
  clearTimeout(timer)
  const spot=$('#toast')
  ;(dialog.open?dialog:document.body).append(spot)
  spot.hidden=false;spot.textContent=s
  timer=setTimeout(()=>spot.hidden=true,4600)
}
async function request(path,data={},audio=false,onEvent){
  const answer=await transport(path,data,audio,onEvent)
  if(answer.public)return deviceHistory.save(answer,transport)
  return answer
}
async function readEvents(response,onEvent){
  const reader=response.body.getReader(), decoder=new TextDecoder()
  let pending='',result
  while(true){
    const {value,done}=await reader.read()
    pending+=decoder.decode(value,{stream:!done})
    const lines=pending.split('\n')
    pending=done?'':lines.pop()
    for(const line of lines){
      if(!line.trim())continue
      const event=JSON.parse(line)
      if(event.error)throw Error(event.error)
      if(event.result)result=event.result
      else onEvent(event)
    }
    if(done)break
  }
  if(!result)throw Error('连接中断，请刷新查看最新对话')
  return result
}
async function transport(path,data={},audio=false,onEvent){
  let binary=data instanceof Int16Array
  const live=onEvent&&state?.public&&window.ReadableStream&&window.TextDecoder
  const playback=live&&customVoice()&&!fastVoice()?{'X-Echo-Quick':'1','X-Echo-Playback':typeof deviceVoice!=='undefined'&&deviceVoice.ready()?'device':'reference'}:{}
  const r=await fetch(path,{method:'POST',headers:{'X-Echo':'1',...playback,Accept:live?'application/x-ndjson':'*/*','Content-Type':binary?'application/octet-stream':'application/json','X-Chat':chat?.id||0,'X-Last':last?.id||0},
    body:binary?data:JSON.stringify({id:chat?.id,...data})})
  if(live&&r.ok&&r.headers?.get('content-type')?.includes('application/x-ndjson'))return readEvents(r,onEvent)
  if(audio&&r.ok)return r.arrayBuffer()
  let json=await r.json().catch(()=>{throw Error('服务正在重新连接，请稍后再试')})
  if(json.reload){
    if(chat&&path!=='/restore'&&path!=='/history')await refresh(chat.id)
    throw Error('已重新连接，请再说一次')
  }
  if(json.pair){pairScreen();throw Error('请先配对')}
  if(!r.ok)throw Error(json.error||'操作失败')
  return json
}
window.addEventListener('unhandledrejection',e=>{e.preventDefault();notice(e.reason?.message||'请检查网络并重新连接')})
function modal(title,html,page=''){
  stopTalk()
  screen=page;$('#close').hidden=page==='pair'
  $('h2').textContent=title;box.innerHTML=html
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
}
function closeModal(){dialog.close();screen=''}
$('#close').onclick=closeModal
dialog.oncancel=e=>{if(screen==='pair')e.preventDefault()}
dialog.onclick=e=>{if(e.target===dialog&&screen!=='pair'){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeModal()}}
function pairScreen(){
  modal('连接电脑上的 Echo','<p>请在电脑「手机端安装」获取一次性配对码。若要安装，请先用 Safari 分享菜单添加到主屏幕，再从图标打开。</p><form id="pair"><input required inputmode="numeric" placeholder="8 位配对码" maxlength="8"><button class="primary">配对并继续</button></form>','pair')
  $('#pair').onsubmit=async e=>{e.preventDefault();await request('/pair',{code:$('#pair input').value});closeModal();refresh(current())}
}
function customVoice(){return state?.public&&['gpt1','gpt2'].includes(chat.voice)}
function fastVoice(){return customVoice()&&!!window.speechSynthesis&&localStorage['echoPlayback.'+chat.id]==='fast'}
function playbackProfile(){return fastVoice()?{...chat,voice:'system'}:chat}
function renderVoiceMode(){
  const b=$('#voiceMode')
  b.hidden=!customVoice()
  if(b.hidden)return
  const fast=fastVoice()
  b.dataset.fast=String(fast)
  b.textContent=fast?'快速 · 系统美音':'音色 · '+chat.voice
  b.title=fast?'切换到 '+chat.voice:'切换到快速系统美音'
  if(!fast&&typeof deviceVoice!=='undefined')deviceVoice.prepare()
  b.setAttribute('aria-label',b.textContent+'，'+b.title)
}
$('#voiceMode').onclick=()=>{
  if(!window.speechSynthesis)return notice('此浏览器不支持系统朗读，请用 Safari 或 Edge')
  const fast=!fastVoice(),replay=['loading','speaking'].includes(mode)
  localStorage['echoPlayback.'+chat.id]=fast?'fast':'custom'
  renderVoiceMode()
  notice(fast?'快速对练使用设备美音，人物音色已保留':chat.voice+' 每句需等待合成，可随时切回快速模式')
  if(replay&&!pending.has(chat.id))say()
}
function setMode(m,tip){
  mode=m;document.body.dataset.mode=m
  const loading=m==='loading',speaking=m==='speaking',busy=m==='thinking'
  const listen=$('#listen')
  listen.disabled=busy||!chat
  listen.innerHTML=icon(loading?'loading':speaking?'stop':'volume')
  listen.setAttribute('aria-busy',String(loading))
  listen.setAttribute('aria-pressed',String(speaking))
  listen.title=loading?'正在准备语音':speaking?'停止播放':'重听'
  listen.setAttribute('aria-label',listen.title)
  $('#voiceMode').disabled=pending.has(chat?.id)
  $('#status').textContent=tip||({idle:$('#typing').hidden?'点击麦克风，开始对练':'按回车发送',speaking:chat.name+' 正在说话',thinking:chat.name+' 正在想…',listening:'正在听 · 点击停止对练'})[m]
  $('#mic').innerHTML=icon(talk.active||speaking||loading?'stop':'mic')
  $('#mic').title=talk.active?'结束对练':speaking||loading?'停止播放':'开始对练'
  $('#mic').setAttribute('aria-label',$('#mic').title)
  $('#send').disabled=pending.has(chat?.id)||busy
  $('#mic').disabled=busy&&!talk.active
  updateFace()
}
function updateFace(){
  if(!chat)return
  const el=$('#sprite')
  if(el.firstElementChild?.dataset.pet!==String(chat.pet))el.innerHTML=petArt(chat.pet)
}
function stopTalk(tip){
  generation++;talk.stop()
  if(chat)setMode(pending.has(chat.id)?'thinking':'idle',tip)
}
function avatar(n){return '<div class="avatar v'+n+'">'+petArt(n)+'</div>'}
function list(){
  const filter=$('#filter').value.trim().toLowerCase()
  $('nav').innerHTML=state.chats.filter(c=>(c.name+c.role).toLowerCase().includes(filter)).map(c=>
    '<div class="item '+(chat.id===c.id?'active':'')+'"><button class="person" data-id="'+c.id+'">'+avatar(c.pet)+'<span><b>'+E(c.name)+'</b><small>'+E(c.role)+(pending.has(c.id)?' · 回复中':'')+'</small></span></button><button class="icon edit" data-id="'+c.id+'" title="编辑 '+E(c.name)+'">'+icon('dots')+'</button></div>').join('')||'<p class="muted">没有匹配的对话</p>'
  $$('.person,.edit').forEach(el=>el.onclick=async()=>{
    hideSidebar()
    await refresh(+el.dataset.id)
    if(el.classList.contains('edit'))person()
  })
}
function apply(s,keepMode=false){
  $('#retryTurn').hidden=true
  state=s;chat=s.chats.find(c=>c.id===s.current);last=s.messages.at(-1)
  localStorage.echoChat=chat.id
  renderVoiceMode()
  list()
  $('#sprite').setAttribute('aria-label',chat.name+' · 编辑人物和音色')
  $('#who strong').textContent=chat.name
  $('#who span').textContent=chat.role
  $('#provider').textContent=last.kind==='示例'?'示例对练':chat.cloud&&state.connected?(state.chatProvider==='deepseek'?'DeepSeek 对练':'GPT 对练'):state.local?'本地对练':'示例对练'
  $('#slow').textContent=Number.isInteger(chat.speed)?chat.speed+'.0×':chat.speed+'×'
  $('#pattern').classList.toggle('on',chat.patterns.length>0)
  $('#pattern span').textContent=chat.patterns.length?'句型 '+chat.done.length+'/'+chat.patterns.length:'句型练习'
  $('#target').hidden=!chat.patterns.length
  $('#target').textContent=chat.patterns.find(p=>!chat.done.includes(p))||'本轮句型全部完成 ✓'
  const prev=s.messages.at(-2)?.role==='user'?s.messages.at(-2):null
  document.body.classList.toggle('compact',last.text.length>65||!!prev||!!chat.patterns.length)
  $('#last').hidden=!prev;$('#last').textContent=prev?'我  ·  '+prev.text:''
  $('h1').textContent=last.text
  $('#zh').textContent=chat.translation?last.zh||'':''
  $('#trans').classList.toggle('on',!!$('#zh').textContent)
  $('#hintBox').hidden=!last.tip
  $('#hintBox').textContent=last.tip||''
  if(chat.translation&&!last.zh)translate(last)
  if(!keepMode)setMode(pending.has(chat.id)?'thinking':'idle')
  else{$('#voiceMode').disabled=false;$('#send').disabled=false}
  if(s.warning)notice(s.warning)
  if(last.kind==='本地'&&chat.cloud&&state.connected&&s.warning)$('#provider').textContent='本地对练'
  if(state.public){
    $('#phone').textContent='安装到 iPhone'
    const info='设备或 Echo 服务器转写录音，'+(state.chatProvider==='deepseek'?'DeepSeek API':'GPT 对话服务')+' 处理对话文字'+(state.speechGPU?'，参考音色的英文朗读由 '+state.gpuProvider+' 处理':'')
    $('#provider').title=info
    if(!localStorage.echoNotice){notice(info);localStorage.echoNotice='1'}
  }
  document.title=chat.name==='Echo'?'Echo · 英语口语对练':chat.name+' · Echo 口语对练'
  $('#workspace').scrollTop=0
}
async function refresh(id){
  const stamp=++view
  stopTalk()
  $('#utterance').value=''
  const s=await request('/state',{id})
  if(stamp===view)apply(s)
}
async function save(changes){
  const s=await request('/save',{...chat,...changes})
  if(s.current===chat.id)apply(s)
}
async function translate(m,explicit=false){
  const serial=(m.counter||0)+1;m.counter=serial
  if(explicit)$('#zh').textContent='翻译中…'
  try{
    const zh=m.zh||(await request('/translate',{mid:m.id})).zh
    if(last!==m||m.counter!==serial)return
    m.zh=zh
    $('#zh').textContent=zh||''
    $('#trans').classList.toggle('on',!!zh)
    if(!zh&&explicit)notice('暂时没有翻译')
  }catch{if(m===last)$('#zh').textContent=''}
}
function wait(n=0){
  if(!talk.active)return
  setMode('listening')
  talk.listen(n>=2?0:chat.wait,pcm=>submit(pcm),async()=>{
    if(n===1){stopTalk('已暂停 · 准备好再点麦克风');return}
    await submit({action:'help'},n+1)
  })
}
async function playLine(text,g,event){
  talk.pause()
  const c=playbackProfile()
  const custom=['gpt1','gpt2'].includes(c.voice)
  const accelerated=custom&&typeof deviceVoice!=='undefined'&&deviceVoice.ready()
  const preparing=accelerated?'设备加速 · '+c.voice:'正在合成 '+c.voice
  setMode('loading',custom?preparing:'正在启动朗读…')
  const startedAt=Date.now()
  const ticker=custom&&typeof setInterval!=='undefined'?setInterval(()=>{
    if(g!==generation||mode!=='loading'){clearInterval(ticker);return}
    const seconds=Math.floor((Date.now()-startedAt)/1000)
    $('#status').textContent=preparing+' · '+seconds+' 秒'
  },1000):null
  try{
    await talk.play(text,c,custom,(device,index)=>{
      if(g!==generation)return
      if(device==='waiting')return setMode('loading',c.voice+' · 正在准备下一句…')
      const label={quick:'快速接话',gpu:'GPU 加速',cache:'重听',cpu:'分句播放',device:'设备加速'}[device]
      setMode('speaking',label?chat.name+' 正在说话 · '+label+(index>1?' · 第 '+index+' 段':''):'')
    },event?.voice===c.voice?event.clips:undefined)
    return true
  }catch(e){
    if(g===generation){stopTalk('朗读中断 · 点喇叭重试');notice(e.message)}
    return false
  }finally{if(ticker)clearInterval(ticker)}
}
function afterLine(g,n,check=true){
  if(g!==generation)return
  if(talk.active&&check){setTimeout(()=>{if(g===generation)wait(n)},130)}
  else setMode('idle')
}
async function say(text=last.text,n=0,check=true){
  const g=++generation
  if(await playLine(text,g))afterLine(g,n,check)
}
async function submit(payload,n=0){
  const id=chat.id
  if(pending.has(id))return
  const g=++generation, v=view
  let heard=payload.text
  const wasTalking=talk.active
  $('#retryTurn').hidden=true
  talk.cancel();talk.pause()
  pending.add(id);list();setMode('thinking');$('#hintBox').hidden=true
  try{
    const binary=payload instanceof Int16Array
    let early
    if(binary)setMode('thinking','正在听清你说的话…')
    function progress(event){
      if(g!==generation||v!==view||chat.id!==id||dialog.open)return
      if(event.heard){heard=event.heard;setMode('thinking')}
      if(heard){
        $('#last').hidden=false
        $('#last').textContent='我  ·  '+heard
      }
      if(event.en&&!early){
        $('h1').textContent=event.en
        $('#zh').textContent=''
        early=playLine(event.en,g,event)
      }
    }
    progress({})
    const s=await request(binary?'/voice':'/turn',binary?payload:{last:last.id,...payload},false,progress)
    pending.delete(id)
    if(chat.id!==id)return
    if(v!==view){await refresh(id);return}
    apply(s,!!early&&g===generation)
    if(g===generation&&!dialog.open){
      if(early){if(await early)afterLine(g,n)}
      else await say(last.text,n)
    }
  }catch(e){
    pending.delete(id)
    if(chat.id!==id)return
    if(heard&&!wasTalking&&!$('#utterance').value)$('#utterance').value=heard
    if(heard&&e.message.startsWith('GPT')&&v===view&&g===generation){
      talk.pause()
      setMode('idle',e.message)
      const retry=$('#retryTurn')
      retry.hidden=false
      retry.onclick=()=>{
        retry.hidden=true
        if(chat.id!==id||v!==view)return
        if(!wasTalking&&$('#utterance').value===heard)$('#utterance').value=''
        submit({text:heard},n)
      }
      return
    }
    if(e.message.includes('没听清')&&talk.active&&n===0){
      $('#hintBox').hidden=false;$('#hintBox').textContent='没听清，可以再说一次吗？'
      await say('Sorry, I missed that. Could you say it again?',1)
    }else{stopTalk();notice(e.message)}
  }finally{list()}
}
$('#mic').onclick=async()=>{
  if(talk.active||mode==='speaking'||mode==='loading'){stopTalk('已暂停 · 点击继续');return}
  if(mode==='thinking')return
  setMode('thinking','正在连接麦克风…')
  try{if(await talk.begin()){if(state.public)dictation.prepare();await say()}}
  catch(e){stopTalk();notice(e.name==='NotAllowedError'?'请允许麦克风权限，也可以点左侧键盘输入':e.name==='NotFoundError'?'未检测到麦克风，请连接设备或使用键盘':e.message)}
}
$('#listen').onclick=()=>{
  if(!chat||mode==='thinking')return
  if(mode==='loading'){
    talk.unlock()
    return notice(fastVoice()||!customVoice()?'正在启动朗读，请稍候':'正在合成 '+chat.voice+'，无需重复点击')
  }
  if(mode==='speaking')return stopTalk()
  say()
}
$('#slow').onclick=async()=>{if(mode==='thinking')return;stopTalk();const speeds=[.75,.9,1,1.1,1.2];await save({speed:speeds[(speeds.indexOf(chat.speed)+1)%speeds.length]});await say()}
$('#trans').onclick=()=>{if($('#zh').textContent){$('#zh').textContent='';last.counter=(last.counter||0)+1;$('#trans').classList.remove('on')}else translate(last,true)}
$('#hint').onclick=()=>{
  let b=$('#hintBox')
  if(!b.hidden){b.hidden=true;return}
  b.hidden=false
  b.textContent='可以试试  ·  '+(last.hint||chat.patterns.find(p=>!chat.done.includes(p))||'Could you put that another way?')

}
function keyboard(on){
  $('#typing').hidden=!on;$('.talk').hidden=on
  stopTalk()
  if(on)$('#utterance').focus()
}
$('#keyboard').onclick=()=>keyboard(true)
$('#back').onclick=()=>keyboard(false)
$('#typing').onsubmit=e=>{
  e.preventDefault()
  const text=$('#utterance').value.trim()
  if(!text||pending.has(chat.id))return
  talk.unlock();$('#utterance').value='';submit({text})
}
function hideSidebar(){document.body.classList.remove('open')}
$('#fold').onclick=()=>{hideSidebar();if(innerWidth>880)document.body.classList.add('folded')}
$('#expand').onclick=()=>{document.body.classList.remove('folded');if(innerWidth<=880)document.body.classList.add('open')}
$('#shade').onclick=hideSidebar
$('#find').onclick=()=>{$('#filter').hidden=!$('#filter').hidden;$('#filter').value='';list();$('#filter').focus()}
$('#filter').oninput=list
function person(fresh=false){
  const c=fresh?{name:'',role:'好朋友',pet:state.chats.length%6,bio:'',voice:'system'}:chat
  let pet=c.pet
  modal(fresh?'新建对话':'编辑人物','<form id="personForm"><div class="row">'+Array.from({length:6},(_,i)=>'<button class="avatar v'+i+(pet===i?' chosen':'')+'" type="button" title="形象 '+(i+1)+'">'+petArt(i)+'</button>').join('')+'</div><div class="row"><label>昵称<input required maxlength="20" placeholder="例如 Alex" id="name" value="'+E(c.name)+'"></label><label>身份<input required id="role" maxlength="32" value="'+E(c.role)+'"></label></div><div class="row">'+['好朋友','对象','外教','同学','面试官'].map(x=>'<button class="chip" type="button">'+x+'</button>').join('')+'</div><label>性格与聊天方式<textarea id="bio" maxlength="480" placeholder="例如：温柔幽默，喜欢聊电影。多给我一点思考时间。">'+E(c.bio)+'</textarea></label><label>AI 合成音色<select id="voice">'+[['system','系统美音 · 自然'],['lower','系统美音 · 低沉'],...(c.sample?[['sample','参考音色 · 本地合成']]:[]),...(state.voices||[]).map(v=>[v,v+(state.public?' · 美式英语':' · 本机音色转换')]),...(state.gateway||state.public?[]:[['marin','Marin · OpenAI'],['cedar','Cedar · OpenAI'],['coral','Coral · OpenAI'],['ash','Ash · OpenAI'],['custom','OpenAI 自定义音色 ID']])].map(([v,n])=>'<option value="'+v+'">'+n+'</option>').join('')+'</select></label><input hidden id="voiceId" placeholder="voice_…" value="'+E(c.voice.startsWith('voice_')?c.voice:'')+'"><p>系统语音取决于设备。'+(state.public?'gpt1、gpt2 使用你提供的参考音色特征合成，美式英语发音按新句子生成。':'gpt1、gpt2 参考音色只转换说话人的音色。')+'</p><button class="primary">'+(fresh?'创建并开始':'保存人物')+'</button></form>'+(fresh?'<p>创建后，在人物设置里可添加自己的参考录音。</p>':'<hr><div class="row"><button id="sample" class="secondary">参考录音与试听</button><button class="red" id="del">删除对话</button></div>'))
  if(state.public){
    if($('#sample'))$('#sample').remove()
    if(fresh)box.lastElementChild.remove()
  }
  if(state.public&&(state.voices||[]).length){
    const voiceInfo=state.speechGPU?'由 '+E(state.gpuProvider)+' GPU 按句合成，首次启动需要等待。只有待朗读的英文和音色编号随请求发送，音色特征保存在服务端。':'当前使用免费 CPU 分句合成，首次试听可能需要约 1–2 分钟。'
    $('#voice').closest('label').insertAdjacentHTML('afterend','<div class="row"><button type="button" class="secondary" id="previewVoice">试听所选音色</button><span id="previewStatus" role="status" aria-live="polite"></span></div><p>gpt1、gpt2 是两段已授权的参考音色。'+voiceInfo+'音色为 AI 合成，无法逐一复现原录音中的呼吸和情绪。</p>')
    $('#previewVoice').onclick=async()=>{
      const button=$('#previewVoice'), status=$('#previewStatus'), voice=$('#voice').value
      const selected={...chat,voice}
      button.disabled=true;status.textContent='正在合成 '+voice+'…'
      try{
        await talk.play('Hey, how’s your day going?',selected,true,()=>status.textContent='正在试听 '+voice)
        if($('#voice')?.value===voice)status.textContent='试听结束'
      }catch(err){status.textContent=err.message||'暂时未能合成，请稍后重试'}
      finally{button.disabled=false}
    }
  }
  $$('#personForm .avatar').forEach((el,i)=>el.onclick=()=>{$$('.chosen').forEach(b=>b.classList.remove('chosen'));pet=i;el.classList.add('chosen')})
  $$('.chip').forEach(b=>b.onclick=()=>$('#role').value=b.textContent)
  $('#voice').value=c.voice.startsWith('voice_')?'custom':c.voice
  $('#voice').onchange=()=>{
    $('#voiceId').hidden=$('#voice').value!=='custom'
    if($('#previewVoice'))$('#previewVoice').disabled=!['gpt1','gpt2'].includes($('#voice').value)
    if($('#previewStatus'))$('#previewStatus').textContent=''
    if($('#previewVoice'))$('#previewVoice').title='用所选人物音色试听'
    talk.cancel()
  }
  $('#voice').onchange()
  $('#personForm').onsubmit=async e=>{
    e.preventDefault()
    const changes={pet,name:$('#name').value,role:$('#role').value,bio:$('#bio').value,voice:$('#voice').value==='custom'?$('#voiceId').value:$('#voice').value}
    if(!['system','lower','sample','gpt1','gpt2'].includes(changes.voice)&&!state.connected){notice('请先在电脑设置中连接 OpenAI');return}
    const choseVoice=fresh||changes.voice!==chat.voice
    if(fresh){$('#filter').value='';apply(await request('/new',changes))}else await save(changes)
    if(customVoice()&&choseVoice){localStorage['echoPlayback.'+chat.id]='custom';renderVoiceMode()}
    closeModal();hideSidebar()
  }
  if(!fresh){
    if($('#sample'))$('#sample').onclick=samples
    $('#del').onclick=async()=>{if(confirm('删除 '+c.name+' 的对话、记忆和音色样本？此操作无法撤销。')){apply(await request('/delete'));closeModal()}}
  }
}
$('#create').onclick=()=>person(true)
$('#who').onclick=$('#sprite').onclick=()=>person()
function samples(){
  modal('参考录音与试听','<p>选择 3–25 秒的单人清晰录音，建议用自然美式英语，避免背景音乐。参考音频只用于提取说话人的音色。合成内容由 Pocket TTS 重新生成，句子按英语模型的标准美式发音读出，不复用原录音的故事、措辞或发音。语气会根据标点和对话内容变化。</p><label class="check"><input type="checkbox" id="consent">声音属于我，或我已获得说话者的授权</label><input id="file" type="file" accept="audio/*,.m4a,.wav,.mp3"><button id="upload" class="primary">保存并应用到 '+E(chat.name)+'</button><hr><button id="test" class="secondary">试听当前音色</button> '+(chat.sample?'<button id="erase" class="red">移除样本</button>':''))
  $('#upload').onclick=async()=>{
    if(!$('#consent').checked||!$('#file').files.length)return notice('请勾选授权并选择一段录音')
    const file=$('#file').files[0]
    if(file.size>20*1024*1024)return notice('文件不能超过 20 MB')
    const decoded=await talk.unlock().decodeAudioData(await file.arrayBuffer()).catch(()=>null)
    if(!decoded)return notice('无法解码，请换成 WAV 或 MP3')
    const audio=pcm16(decoded.getChannelData(0),decoded.sampleRate)
    apply(await request('/sample',audio));samples();notice('音色已应用')
  }
  $('#test').onclick=()=>say('Hey, it’s great to see you! What should we talk about today?')
  if($('#erase'))$('#erase').onclick=async()=>{if(confirm('确定移除这段参考录音？')){apply(await request('/removeSample'));samples()}}
}
function patterns(){
  modal('句型练习','<label>今天想练哪些句型？<textarea id="pats" rows="5" placeholder="每行一个，例如 If I were …">'+E(chat.patterns.join('\n'))+'</textarea></label><p>最多 12 个。搭档会根据句型提问，你说出来后就打勾。识别结果仅供参考。</p><div class="row">'+['If I were …','I used to …','The more … the more …','I wish …','not only … but also …','I would rather …','I’m looking forward to …'].map(x=>'<button class="chip">+ '+x+'</button>').join('')+'</div><button id="doPractice" class="primary">开始新一轮练习</button><div class="row"><button id="free" class="link">改为自由对话</button></div>')
  $$('.chip').forEach(b=>b.onclick=()=>{const v=$('#pats');v.value=[...new Set([...v.value.split('\n'),b.textContent.slice(2)])].filter(Boolean).join('\n')})
  $('#doPractice').onclick=async()=>{
    talk.unlock()
    const patterns=$('#pats').value.split('\n').map(p=>p.trim()).filter(Boolean)
    if(!patterns.length||patterns.length>12)return notice('请填写 1 到 12 个句型')
    await save({patterns,reset:true});closeModal();submit({action:'start'})
  }
  $('#free').onclick=async()=>{await save({patterns:[]});closeModal();notice('已切回自由对话')}
}
$('#pattern').onclick=patterns
function memory(){
  modal(chat.name+' 的记忆','<p>这里只存当前对话的记忆。聊天时会提取部分偏好和事实，你也可以手动补充或删除。删除记忆不会改写历史消息。</p><form class="row" id="add"><input required maxlength="180" placeholder="比如：我在准备六级口试"><button class="secondary">记住</button></form>'+state.memory.map(m=>'<div class="note"><span>'+E(m.fact)+'</span><button class="icon" title="忘记这条" data-forget="'+m.id+'">'+icon('close')+'</button></div>').join('')+(state.memory.length?'':'<p>还没有记忆，聊聊你的兴趣吧。</p>'))
  $('#add').onsubmit=async e=>{e.preventDefault();apply(await request('/remember',{fact:$('#add input').value}));memory()}
  $$('[data-forget]').forEach(b=>b.onclick=async()=>{apply(await request('/forget',{mid:+b.dataset.forget}));memory()})
}
$('#memory').onclick=memory
function historyPanel(){
  modal('对话记录 · '+chat.name,'<button class="link" id="more">查看更早记录</button><section id="logs"></section>','history')
  const logs=$('#logs'),more=$('#more')
  async function show(rows){
    const top=dialog.scrollHeight
    logs.insertAdjacentHTML('afterbegin',rows.map(r=>{
      let mine=r.role==='user'
      return '<div class="muted '+(mine?'alignRight':'')+'">'+(mine?'我':E(chat.name))+' · '+new Date(r.at).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})+' '+E(r.kind)+'</div><div class="bubble '+(mine?'me':'')+'">'+E(r.text)+(mine?'':'<button class="icon play" title="重听">'+icon('volume')+'</button>')+(r.zh?'<small>'+E(r.zh)+'</small>':'')+(r.tip?'<small>'+E(r.tip)+'</small>':'')+'</div>'
    }).join(''))
    $$('.play').forEach(b=>b.onclick=()=>say(b.parentElement.firstChild.textContent))
    more.hidden=rows.length<60
    more.onclick=async()=>show(await request('/history',{before:rows[0].id}))
    dialog.scrollTop=dialog.scrollHeight-top
  }
  show(state.messages);dialog.scrollTop=dialog.scrollHeight
}
$('#history').onclick=historyPanel
dialog.addEventListener('close',()=>{talk.cancel();if(chat&&['loading','speaking'].includes(mode))setMode('idle')})
function settings(){
  modal('对练设置','<label>对话模型<select id="cloud"><option value="0">本地 · Qwen 2.5 + Vosk</option><option value="1">GPT · 文字理解 + 本地听音</option></select></label><p>本地模式不上传对话，仅做自然复述和听不清提醒。GPT 模式会把近期对话、相关记忆和本轮识别文字发至网关，按服务用量计费。原始语音只在电脑本地识别。AI 语音仅用于练习。</p><label class="check"><input type="checkbox" id="coach" '+(chat.coach?'checked':'')+'>自然纠音 · 先回应内容，再示范读法</label><label class="check"><input type="checkbox" id="translation" '+(chat.translation?'checked':'')+'>自动显示中文翻译</label><label>沉默多久后主动接话<select id="wait">'+[8,14,20,30,45,0].map(x=>'<option value="'+x+'">'+(x?x+' 秒':'不主动接话')+'</option>').join('')+'</select></label><label>朗读速度<select id="speed">'+[.75,.9,1,1.1,1.2].map(s=>'<option value="'+s+'">'+s+'×</option>').join('')+'</select></label><button class="primary" id="save">保存当前对话设置</button><div class="row"><button id="customize" class="link">人物和音色</button><button class="link" id="reference">上传参考录音</button></div><hr><h3>GPT 服务 · '+(state.connected?'已连接':'未配置')+'</h3>'+(state.desktop?'<p>当前使用已授权的 GPT 网关。密钥由 Windows 当前账户加密保存在这台电脑上，聊天内容会发送到该服务并按其规则计费。</p><input id="key" type="password" autocomplete="off" placeholder="sk-…"><div class="row"><button class="secondary" id="connect">保存密钥</button><button class="red" id="disconnect">删除本地密钥</button></div>':'<p>请在电脑上配置 GPT 服务。</p>'))
  if(state.public){
    const deepseek=state.chatProvider==='deepseek'
    $('#cloud').innerHTML='<option value="1">'+(deepseek?'DeepSeek':'GPT')+' · 美式对练</option><option value="0">示例练习 · 固定问题</option>'
    const desc=$('#cloud').parentElement.nextElementSibling
    desc.textContent='优先在设备上识别英语。识别包尚未就绪、识别失败或关闭此项时，录音会发送至 Echo 服务器转写。对练时，转写文字、近期对话、人物和记忆会发送给'+(deepseek?' DeepSeek'+(state.gateway?'，不可用时改用 GPT 网关':''):state.gateway?' GPT 网关':' OpenAI')+'。'
    desc.insertAdjacentHTML('afterend','<label class="check"><input id="localASR" type="checkbox"> 边说边识别 · 首次约 45 MB</label>')
    $('#localASR').checked=dictation.enabled()
    if(typeof deviceVoice!=='undefined'){
      desc.insertAdjacentHTML('afterend','<div class="voiceBoost"><strong>gpt1 / gpt2 · 设备加速</strong><p>首次建议用 Wi-Fi 下载。常用回应和追问可直接播放，其他内容边说边合成。设备生成美式发音，音色特征留在服务器。若设备不支持，仍用所选音色在服务器合成。</p><button type="button" id="deviceBoost" class="secondary"></button></div>')
      deviceVoice.settings($('#deviceBoost'))
      desc.insertAdjacentHTML('afterend','<label class="check"><input id="shortPause" type="checkbox"> 设备加速时快速接话 · 停顿约 0.6 秒发送，关闭后约 0.9 秒</label>')
      $('#shortPause').checked=localStorage.echoShortPause!=='no'
    }
    $('#reference').textContent='导出对话和记忆'
    $('#coach').parentElement.lastChild.textContent=' 听不清时自然追问，示范美式读法'
    $('#reference').parentElement.insertAdjacentHTML('afterend','<button class="link" id="importBackup">在新设备上导入备份</button><input hidden id="backupFile" type="file" accept=".json,application/json">')
    $('#importBackup').onclick=()=>$('#backupFile').click()
    $('#backupFile').onchange=async e=>{
      const file=e.target.files[0]
      if(!file)return
      try{
        const result=await deviceHistory.importArchive(file,transport)
        if(result){apply(result);closeModal();hideSidebar();notice('已恢复对话和记忆')}
      }catch(err){notice(err instanceof SyntaxError?'请选择 Echo 导出的 JSON 文件':err.message)}
    }
    box.lastElementChild.textContent='对话在此浏览器备份，服务器保留临时副本。清除网站数据或更换设备可能丢失记录。'
  }
  for(const k of ['wait','speed','cloud'])$('#'+k).value=Number(chat[k])
  $('#save').onclick=async()=>{
    if(+$('#cloud').value&&!state.connected)return notice('请先配置 OpenAI 官方密钥')
    if(state.public&&$('#shortPause'))localStorage.echoShortPause=$('#shortPause').checked?'yes':'no'
    if(state.public)dictation.configure($('#localASR').checked)
    await save({cloud:!!+$('#cloud').value,translation:$('#translation').checked,coach:$('#coach').checked,wait:+$('#wait').value,speed:+$('#speed').value})
    closeModal();hideSidebar()
  }
  $('#customize').onclick=()=>person()
  $('#reference').onclick=state.public?deviceHistory.download:samples
  if(state.desktop){
    $('#connect').onclick=async()=>{if(!$('#key').value.trim())return notice('请填写密钥');apply(await request('/key',{key:$('#key').value}));settings();$('#cloud').value=1;notice('密钥已保存，请保存对话设置启用 GPT')}
    $('#disconnect').onclick=async()=>{if(confirm('删除电脑上保存的 Echo 密钥？')){apply(await request('/key',{key:''}));settings()}}
  }
}
$('#settings').onclick=$('#adjust').onclick=$('#provider').onclick=settings
function phone(){
  if(!state)return
  if(state.public){
    modal('把 Echo 放到主屏幕','<p>在 iPhone 的 Safari 中打开下面的网址，点「分享」→「添加到主屏幕」→「添加」。如果看到「作为网页 App 打开」，请保持开启。</p><p>'+E(location.origin)+'</p><button id="copyURL" class="primary">复制网址</button><p>从主屏幕图标打开后再开始练习。首次点击麦克风时允许录音。支持蜂窝网络和 Wi-Fi，无需电脑或配对码。</p><p>主屏幕 App 和 Safari 的记录可能分开保存，建议固定使用同一个入口。</p>')
    $('#copyURL').onclick=async()=>{await navigator.clipboard.writeText(location.origin);notice('已复制网址')}
    return
  }
  modal('安装到 iPhone','<p>推荐使用 <a style="color:#bbc6ff" href="https://echo-speaking-bzdjs7.onrender.com/">Echo 公网版</a>。用 Safari 打开后点分享，添加到主屏幕。可以关电脑，聊天记录与本机版分开保存。</p><h3>可选 · 通过局域网使用本机音色</h3><p>电脑与 iPhone 连入同一可信 Wi-Fi，电脑需保持开机和运行。只有打开局域网连接后，手机才能访问。请勿在公共网络启用。</p>'+(state.desktop?'<button class="primary" id="enable">'+(state.lan?'重新获取安装码':'开启局域网连接并生成安装码')+'</button><section id="guide"></section><div class="row"><button class="red" id="disable">关闭局域网并撤销所有配对</button></div>':'<p>用 Safari 打开电脑上显示的地址，轻点分享，选择「添加到主屏幕」，再从主屏幕打开并输入新的配对码。</p>'))
  if(!state.desktop)return
  $('#enable').onclick=async()=>{
    const d=await request('/lan',{enable:true})
    state.lan=true
    $('#guide').innerHTML='<h3>1 · 首次安装，验证本机证书</h3><p>iPhone 麦克风需要可信 HTTPS。扫描下方二维码下载 Echo.cer。在「设置 → 通用 → VPN 与设备管理」核对证书详情的 SHA-256 指纹与电脑完全一致后再安装。若不一致或无法核对，请取消。</p><img class="qr" src="'+d.cert+'"><p>'+E(d.sha)+'</p><p>仅信任这台电脑生成的 Echo Local 证书。在「设置 → 通用 → 关于本机 → 证书信任设置」启用它。停用后请移除描述文件。</p><h3>2 · 安装 Echo</h3><img class="qr" src="'+d.app+'"><p>'+E(d.url)+'<br>用 Safari 扫码打开，分享 → 添加到主屏幕。请直接从主屏幕图标打开后再配对。</p><h3>3 · 一次性配对码　'+d.code+'</h3><p>10 分钟有效。若 Wi-Fi 地址改变，请重新安装并删除旧证书。</p>'
  }
  $('#disable').onclick=async()=>{await request('/lan',{enable:false});state.lan=false;phone();notice('已关闭手机连接')}
}
$('#phone').onclick=phone
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)stopTalk()
  else if(chat&&!pending.size&&!dialog.open&&!$('#utterance').value)refresh(chat.id)
})
window.addEventListener('pagehide',()=>stopTalk())
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&!dialog.open){stopTalk();hideSidebar()}})
$('#status').textContent='正在连接 Echo，首次启动可能需要约一分钟…'
$('#mic').disabled=true
$('#listen').disabled=true
refresh(current()).catch(()=>{
  $('#status').textContent='连接未完成，请刷新页面'
  notice('暂时无法连接 Echo，请稍后重试')
})
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{})
