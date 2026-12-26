import os, sys
from pathlib import Path
ROOT=Path(__file__).resolve().parent
os.chdir(ROOT)
sys.path.insert(0,str(ROOT/'lib'))
import io, json, sqlite3, secrets, time, socket, ssl, ipaddress, threading, base64, re, mimetypes, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
from contextlib import contextmanager
import engine as ai
import qrcode

PORT=int(os.getenv('ECHO_PORT','8765'))
HOST=os.getenv('ECHO_HOST','127.0.0.1')
PUBLIC=os.getenv('ECHO_PUBLIC','0')=='1'
DB=ai.DATA/'echo.sqlite3'
USERS=ai.DATA/'users'
LAN=bootstrap=None
pair={}
serial=threading.RLock()
locks=[threading.RLock() for _ in range(128)]
from collections import deque,OrderedDict
from concurrent.futures import Future
import hashlib

# Small in-memory cache only. Never reuse a private line across browser sessions.
_clips=OrderedDict()
_rendering={}
_clip_lock=threading.Lock()
_clip_budget=4*1024*1024

_gpu_calls=deque()
_device_calls=deque()

def allow_device(owner):
    with _clip_lock:
        now=time.monotonic()
        while _device_calls and now-_device_calls[0][0]>=60:_device_calls.popleft()
        if len(_device_calls)>=100 or sum(who==owner for _,who in _device_calls)>=36:return False
        _device_calls.append((now,owner))
        return True

def reserve_gpu(owner):
    if not ai.gpu_enabled():return False
    with _clip_lock:
        now=time.monotonic()
        while _gpu_calls and now-_gpu_calls[0][0]>=86400:_gpu_calls.popleft()
        if len(_gpu_calls)>=180 or sum(who==owner and now-t<60 for t,who in _gpu_calls)>=12:
            return False
        _gpu_calls.append((now,owner))
        return True

def speech(owner,i,text,c,stream=None):
    if not PUBLIC or c['voice'] not in ('gpt1','gpt2'):
        return ai.render_voice(i,text,c)
    text=text.strip()
    if not text:raise ValueError('请输入朗读内容')
    clip=ai.quick_clip(c['voice'],text)
    if clip:return clip
    scope=None if text in ai.BUILTIN_LINES else (owner,i)
    key=(scope,c['voice'],hashlib.sha256(text.encode()).digest())
    with _clip_lock:
        now=time.monotonic()
        for k in [k for k,(deadline,_) in _clips.items() if deadline<=now]:del _clips[k]
        if key in _clips:
            _clips.move_to_end(key)
            return _clips[key][1]
        current=_rendering.get(key)
        if current is None:
            if len(_rendering)>=3:raise ValueError('音色合成排队中，请稍后再试')
            _rendering[key]=future=Future()
    if current is not None:return current.result()
    try:
        if stream:
            clips=[]
            start=time.monotonic()
            for device,clip in ai.speech_stream(i,text,c,reserve_gpu(owner)):
                if not clips:print('First clip',device,round(time.monotonic()-start,2),flush=True)
                clips.append(clip)
                stream(device,clip)
            data=ai.join_clips(clips)
            print('Speech complete',len(clips),round(time.monotonic()-start,2),flush=True)
        else:data=ai.render_voice(i,text,c)
        if len(data)<=1024*1024:
            with _clip_lock:
                _clips[key]=(time.monotonic()+(900 if scope else 86400),data)
                while len(_clips)>32 or sum(len(d) for _,d in _clips.values())>_clip_budget:
                    _clips.popitem(last=False)
        future.set_result(data)
        return data
    except Exception as exc:
        future.set_exception(exc)
        raise
    finally:
        with _clip_lock:_rendering.pop(key,None)
usage=deque()
def allow(owner,ip):
    # Single free instance. Bound total, per-session and per-address API calls.
    with serial:
        t=time.monotonic()
        while usage and usage[0][0]<t-86400:usage.popleft()
        if (len(usage)>=300 or sum(x==owner and ts>t-60 for ts,x,_ in usage)>=10
                or sum(addr==ip and ts>t-3600 for ts,_,addr in usage)>=90):
            return False
        usage.append((t,owner,ip))
        return True

defaults=dict(name='Echo',role='好朋友',bio='',pet=0,patterns=[],done=[],voice='system',speed=1,wait=14,coach=True,cloud=os.getenv('ECHO_PUBLIC')=='1',translation=True)
def profile(d,old=None):
    c=defaults|{k:d[k] for k in defaults if k in d}
    for k,n in [('name',20),('role',32),('bio',480),('voice',110)]:
        c[k]=str(c[k]).strip()[:n]
    if not c['name'] or not c['role']:raise ValueError('请填写昵称和身份')
    if not re.fullmatch(r'system|lower|sample|gpt[12]|marin|cedar|coral|ash|voice_[a-zA-Z0-9_-]+',c['voice']):raise ValueError('音色 ID 格式不正确')
    if PUBLIC and c['voice'] not in ('system','lower','gpt1','gpt2'):raise ValueError('公网版暂不支持这个音色')
    for k in ('coach','cloud','translation'):c[k]=bool(c[k])
    c['pet']=int(c['pet'])%6
    c['speed']=min(1.25,max(.65,float(c['speed'])))
    c['wait']=max(0,min(90,int(c['wait'])))
    c['patterns']=list(dict.fromkeys(str(s).strip()[:100] for s in c['patterns'] if str(s).strip()))[:12]
    c['done']=[p for p in c['patterns'] if p in (old or {}).get('done',[]) and not d.get('reset')]
    return c

def db_file(owner='local'):
    if PUBLIC and owner!='local':
        safe=re.sub(r'[^a-zA-Z0-9_-]','',owner)[:64] or 'guest'
        p=USERS/safe
        p.mkdir(parents=True,exist_ok=True)
        return p/'echo.sqlite3'
    return DB

@contextmanager
def connection(owner='local'):
    db=sqlite3.connect(db_file(owner),timeout=15)
    db.row_factory=sqlite3.Row
    try:
        with db:yield db
    finally:db.close()
def stamp():return datetime.datetime.now().astimezone().isoformat(timespec='seconds')
def message(db,i,role,text,**kw):
    db.execute("insert into messages(cid,role,text,at,info) values(?,?,?,?,?)",(i,role,text,stamp(),json.dumps(kw)))
def create(db,c):
    i=db.execute("insert into chats(config) values(?)",(json.dumps(c),)).lastrowid
    m=ai.starter(next(iter(c['patterns']),''),c)
    message(db,i,'assistant',m.pop('en'),**m)
    return i
def init(owner='local'):
    with connection(owner) as db:
        db.executescript("""PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS chats(id INTEGER PRIMARY KEY AUTOINCREMENT,config TEXT);
        CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT,cid INTEGER,role TEXT,text TEXT,at TEXT,info TEXT);
        CREATE INDEX IF NOT EXISTS msgidx ON messages(cid,id);
        CREATE TABLE IF NOT EXISTS memory(id INTEGER PRIMARY KEY AUTOINCREMENT,cid INTEGER,fact TEXT, UNIQUE(cid,fact));
        CREATE TABLE IF NOT EXISTS devices(token TEXT PRIMARY KEY);""")
        if not db.execute('select count(*) from chats').fetchone()[0]:
            create(db,defaults)
            create(db,defaults|dict(name='Max',role='外教',pet=1,bio='Friendly American English teacher, interested in campus life.',voice='lower'))
            create(db,defaults|dict(name='Luna',role='旅行搭子',pet=2,bio='Adventurous, loves food and travel.',voice='gpt2'))
def config(db,i):
    row=db.execute('select config from chats where id=?',(i,)).fetchone()
    if not row:raise ValueError('找不到对话，请刷新页面')
    return json.loads(row[0])
def history(db,i,limit=60,before=1<<60):
    rows=db.execute('select * from messages where cid=? and id<? order by id desc limit ?',(i,before,limit)).fetchall()
    return [{k:r[k] for k in ('id','role','text','at')}|json.loads(r['info']) for r in reversed(rows)]
def notes(db,i):
    return [dict(r) for r in db.execute('select id,fact from memory where cid=? order by id desc',(i,))]
def state(i,desktop,owner='local'):
    with connection(owner) as db:
        chats=[dict(id=r[0],**json.loads(r[1]),sample=not PUBLIC and ai.voice_path(r[0]).exists()) for r in db.execute("select * from chats order by id")]
        voices=[v for v in ('gpt1','gpt2') if ((ai.DATA/'voices'/f'{v}.pcm').is_file() or (Path('data/tones')/f'{v}.npy').is_file())]
        if i not in [c['id'] for c in chats]:i=chats[0]['id']
        return dict(public=PUBLIC,speechGPU=PUBLIC and ai.gpu_enabled(),gpuProvider=ai.gpu_provider() if PUBLIC else '',chatProvider=ai.chat_provider() if ai.key() else '',chats=chats,current=i,messages=history(db,i),memory=notes(db,i),voices=voices,connected=bool(ai.key()),gateway=ai.gateway(),local=ai.MODEL.exists(),desktop=desktop,lan=bool(LAN),date=stamp())
def turn(i,data,pcm=None,owner='local',emit=None,preload=False,quick=False):
    with connection(owner) as db:
        c=config(db,i)
        hist=history(db,i,26)
        facts=[x['fact'] for x in notes(db,i)]
        if data.get('last') and hist[-1]['id']!=data['last']:raise ValueError('另一台设备更新了对话，请刷新后重试')
    action=data.get('action','talk')
    user=str(data.get('text','')).strip()[:1000]
    if action not in ('talk','start','help'):raise ValueError('未知对话操作')
    if not user and not pcm and action not in ('help','start'):raise ValueError('请先说一句英语')
    partner={**c,'_preload_voice':preload} if preload and c['voice'] in ('gpt1','gpt2') else c
    sent=False
    def progress(event):
        nonlocal sent
        if 'en' in event:
            if sent:return
            sent=True
            if quick and preload:
                clips=ai.quick_audio(c['voice'],event['en'])
                if clips:event={**event,'clips':clips,'voice':c['voice']}
        emit(event)
    user,m,kind,warning=ai.respond(partner,hist,facts,user,pcm,action,progress if emit else None)
    if pcm and not user:raise ValueError('没听清，再说一次吧')
    if emit and not sent:progress({'en':m['en'][:650]})
    if user:
        c['done']=[p for p in c['patterns'] if p in c['done'] or ai.match(p,user) or p in (m.get('used') or [])]
    with connection(owner) as db:
        if user:
            message(db,i,'user',user)
            fact=m.get('fact') or ai.fact_of(user)
            if fact:db.execute("insert or ignore into memory(cid,fact) values(?,?)",(i,str(fact)[:180]))
        message(db,i,'assistant',str(m['en'])[:650],kind=kind,**{k:str(m.get(k) or '')[:400] for k in ('zh','hint','tip')})
        db.execute("update chats set config=? where id=?",(json.dumps(c),i))
    return warning
def restore(owner,backup):
    # Restore to an empty, newly issued device session only.
    with connection(owner) as db:
        if db.execute('select count(*) from messages').fetchone()[0]!=3 or db.execute('select count(*) from memory').fetchone()[0]:
            raise ValueError('当前会话已有记录，无法自动恢复')
        rows=backup['chats']
        if not 1<=len(rows)<=100:raise ValueError('备份格式不正确')
        for t in ('messages','chats','memory'):db.execute('delete from '+t)
        for row in rows:
            i=int(row['id'])
            c=profile(row,row)
            db.execute('insert into chats(id,config) values(?,?)',(i,json.dumps(c)))
            for note in row.get('memory',[])[:300]:
                db.execute('insert or ignore into memory(cid,fact) values(?,?)',(i,str(note['fact'])[:180]))
            messages=row['messages']
            if not messages or messages[-1]['role']!='assistant':raise ValueError('备份缺少消息')
            for m in messages:
                if m['role'] not in ('user','assistant'):raise ValueError('消息格式不正确')
                extra={k:str(m.get(k) or '')[:400] for k in ('zh','tip','hint','kind')}
                db.execute('insert into messages(cid,role,text,at,info) values(?,?,?,?,?)',
                    (i,m['role'],str(m['text'])[:1000],str(m['at'])[:40],json.dumps(extra)))

def qr(s):
    img=qrcode.make(s,border=3,box_size=5)
    out=io.BytesIO()
    img.save(out,format='PNG')
    return 'data:image/png;base64,'+base64.b64encode(out.getvalue()).decode()
def cert(ip):
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization as ser
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import NameOID,ExtendedKeyUsageOID
    root,leaf,pem,key=[ai.DATA/n for n in ('Echo.cer','lan.crt','lan.ip','lan.key')]
    if not (all(p.exists() for p in (root,leaf,pem,key)) and pem.read_text()==ip and time.time()-leaf.stat().st_mtime<300*86400):
        ca=ec.generate_private_key(ec.SECP256R1())
        sk=ec.generate_private_key(ec.SECP256R1())
        cn=lambda s:x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,s)])
        start=datetime.datetime.now(datetime.timezone.utc)-datetime.timedelta(days=1)
        def builder(name,k):
            return x509.CertificateBuilder().subject_name(cn(name)).issuer_name(cn('Echo Local '+ip)).serial_number(x509.random_serial_number()).public_key(k.public_key()).not_valid_before(start).not_valid_after(start+datetime.timedelta(days=365))
        r=builder('Echo Local '+ip,ca).add_extension(x509.BasicConstraints(True,0),True).add_extension(x509.KeyUsage(False,False,False,False,False,True,True,False,False),True).add_extension(x509.SubjectKeyIdentifier.from_public_key(ca.public_key()),False).sign(ca,hashes.SHA256())
        l=builder(ip,sk).add_extension(x509.BasicConstraints(False,None),True).add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address(ip))]),False).add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]),False).add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(ca.public_key()),False).sign(ca,hashes.SHA256())
        root.write_bytes(r.public_bytes(ser.Encoding.DER))
        leaf.write_bytes(l.public_bytes(ser.Encoding.PEM))
        key.write_bytes(sk.private_bytes(ser.Encoding.PEM,ser.PrivateFormat.PKCS8,ser.NoEncryption()))
        pem.write_text(ip)
        # The CA key is not persisted and cannot be used to issue any more certificates.
    ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(leaf,key)
    import hashlib
    return ctx,hashlib.sha256(root.read_bytes()).hexdigest().upper()
def lan(enable,renew=True):
    global LAN,bootstrap
    with serial:
        if not enable:
            for s in (LAN,bootstrap):
                if s:s.shutdown();s.server_close()
            LAN=bootstrap=None
            pair.clear()
            with connection('local') as db:db.execute('delete from devices')
            (ai.DATA/'paired').unlink(missing_ok=True)
            return {}
        if LAN is None:
            with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as s:
                s.connect(('192.0.2.1',80))
                ip=s.getsockname()[0]
            if not ipaddress.ip_address(ip).is_private:raise ValueError('请使用家庭 Wi-Fi')
            ctx,sha=cert(ip)
            tls=ThreadingHTTPServer((ip,PORT+1),Handler)
            try:http=ThreadingHTTPServer((ip,PORT+2),Handler)
            except Exception:tls.server_close();raise
            tls.socket=ctx.wrap_socket(tls.socket,server_side=True)
            LAN,bootstrap=tls,http
            for s in (LAN,bootstrap):threading.Thread(target=s.serve_forever,daemon=True).start()
            pair.update(ip=ip,sha=sha)
            (ai.DATA/'paired').touch()
        if not renew:return {}
        ip=pair['ip']
        pair.update(code='%08d'%secrets.randbelow(10**8),expiry=time.time()+600,tries=0)
        url=f'https://{ip}:{PORT+1}/'
        return dict(code=pair['code'],sha=pair['sha'],url=url,app=qr(url),cert=qr(f'http://{ip}:{PORT+2}/Echo.cer'))

class Handler(BaseHTTPRequestHandler):
    def start_events(self):
        self.protocol_version='HTTP/1.1'
        self.close_connection=True
        # Render/Cloudflare can close an otherwise healthy request while the
        # small CPU instance is loading the reference-voice models.  Keep all
        # writes serialized because a heartbeat can run beside the renderer.
        self._event_lock=threading.Lock()
        self._events_closed=False
        self.send_response(200)
        self.send_header('Content-Type','application/x-ndjson; charset=utf-8')
        self.send_header('Cache-Control','no-store, no-transform')
        self.send_header('X-Accel-Buffering','no')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Transfer-Encoding','chunked')
        self.send_header('Connection','close')
        self.end_headers()
        def emit(event):
            line=json.dumps(event,ensure_ascii=False).encode()+b'\n'
            with self._event_lock:
                if self._events_closed:return
                self.wfile.write(b'%x\r\n'%len(line)+line+b'\r\n')
                self.wfile.flush()
        return emit
    def end_events(self):
        with getattr(self,'_event_lock',threading.Lock()):
            if getattr(self,'_events_closed',False):return
            self._events_closed=True
            self.wfile.write(b'0\r\n\r\n')
            self.wfile.flush()
    def heartbeat(self,emit,stage='rendering'):
        """Send a small NDJSON event while CPU TTS or a provider is busy."""
        stop=threading.Event()
        started=time.monotonic()
        def run():
            while not stop.wait(4):
                try:emit({'stage':stage,'elapsed':round(time.monotonic()-started,1)})
                except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError):break
        thread=threading.Thread(target=run,daemon=True)
        thread.start()
        return stop,thread
    def live_speech(self,i,text,c,warm):
        emit=self.start_events()
        self.connection.settimeout(180)
        heartbeat,heartbeat_thread=self.heartbeat(emit,'rendering')
        sent=0
        def push(device,clip):
            nonlocal sent
            sent+=1
            emit({'audio':base64.b64encode(clip).decode('ascii'),'device':device})
        try:
            emit({'stage':'rendering'})
            audio=speech(self.owner,i,text,c,push)
            if not sent:push('cache',audio)
            emit({'result':{'parts':sent}})
        except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError,TimeoutError):pass
        except ValueError as exc:emit({'error':str(exc) if str(exc) in ('音色合成排队中，请稍后再试','请输入朗读内容') else '语音无法合成，请重试'})
        except Exception as exc:
            print('live speech',type(exc).__name__,flush=True)
            emit({'error':'合成中断，请点喇叭重试'})
        heartbeat.set();heartbeat_thread.join(.2)
        self.end_events()
        if warm and not ai.gpu_enabled():ai.warm_speaker()
    def live_turn(self,i,data,pcm):
        emit=self.start_events()
        heartbeat,heartbeat_thread=self.heartbeat(emit,'replying')
        try:
            emit({'stage':'recognizing' if pcm else 'replying'})
            playback=self.headers.get('X-Echo-Playback')
            warning=turn(i,data,pcm,self.owner,emit,'device' if playback=='device' else playback=='reference',self.headers.get('X-Echo-Quick')=='1')
            emit({'result':state(i,False,self.owner)|dict(warning=warning)})
        except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError):pass
        except ValueError as exc:emit({'error':str(exc)[:120]})
        except Exception as exc:
            # Keep a live turn usable even when a provider or persistence
            # layer raises outside the normal engine fallback path.  A short
            # deterministic reply is preferable to a misleading connection
            # failure.  The detail remains in Render logs for diagnosis.
            print('live turn',type(exc).__name__,repr(exc),flush=True)
            try:
                with connection(self.owner) as db:
                    c=config(db,i)
                    fallback=ai.cloud_fallback('',str(data.get('text','')).strip())
                    message(db,i,'assistant',str(fallback.get('en') or 'Let\'s keep going. What happened next?')[:650],
                            kind='本地兜底',zh=fallback.get('zh',''),hint=fallback.get('hint',''),tip='')
                    db.execute('update chats set config=? where id=?',(json.dumps(c),i))
                emit({'result':state(i,False,self.owner)|dict(warning='云端暂时不可用，已继续对话')})
            except Exception as fallback_exc:
                print('live turn fallback',type(fallback_exc).__name__,repr(fallback_exc),flush=True)
                emit({'error':'对话服务暂时不可用，请稍后再试'})
        heartbeat.set();heartbeat_thread.join(.2)
        self.end_events()
    def log_message(self,*a):pass
    def send(self,obj,typ='application/json',code=200,cookie=None,fp16=False):
        if not isinstance(obj,bytes):obj=json.dumps(obj,ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type',typ)
        if fp16:self.send_header('X-Echo-Format','fp16')
        self.send_header('Content-Length',str(len(obj)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        if self.path=='/pronunciation.js':
            self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'")
        else:self.send_header('Content-Security-Policy',"default-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'self'; object-src 'none'; base-uri 'none'")
        if cookie:self.send_header('Set-Cookie','echo='+cookie+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=31536000')
        if getattr(self,'owner_cookie',None):self.send_header('Set-Cookie','echo_user='+self.owner_cookie+'; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=31536000')
        self.end_headers()
        self.wfile.write(obj)
    def valid_host(self):
        self.desktop=not PUBLIC and self.server.server_address[0]=='127.0.0.1'
        self.host=self.headers.get('Host','')
        if PUBLIC:
            return bool(self.host) and self.host.split(':')[0] not in ('','127.0.0.1','localhost')
        return self.host=='%s:%d'%self.server.server_address or (self.desktop and self.host==f'localhost:{PORT}')
    def do_GET(self):
        path=urlsplit(self.path).path
        if path=='/healthz':return self.send({'ok':True})
        if not self.valid_host():return self.send({},code=403)
        if self.server==bootstrap:
            if path=='/Echo.cer' and pair.get('expiry',0)>time.time():return self.send((ai.DATA/'Echo.cer').read_bytes(),'application/x-x509-ca-cert')
            return self.send({},code=404)
        name='index.html' if path=='/' else path[1:]
        browser_models=('us-v1.json','af-v1.bin','decoder-v1.onnx','kokoro-v1.onnx',
                        'ort.wasm.min.mjs','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm')
        if PUBLIC and name in browser_models+('vosk-0.0.8.js','vosk-worker-0.0.8.js','english-015.tar.gz'):
            import shutil
            p=Path('models')/('kokoro-int8-en-v0_19/model.int8.onnx' if name=='kokoro-v1.onnx' else name)
            if not p.is_file():return self.send({},code=404)
            with p.open('rb') as model:
                self.send_response(200)
                typ={'.js':'application/javascript','.mjs':'application/javascript','.wasm':'application/wasm',
                     '.json':'application/json','.gz':'application/gzip'}.get(p.suffix,'application/octet-stream')
                self.send_header('Content-Type',typ)
                if name=='vosk-worker-0.0.8.js':
                    self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-eval'; connect-src 'self' data:")
                self.send_header('Content-Length',str(p.stat().st_size))
                self.send_header('Cache-Control','public, max-age=2592000, immutable')
                self.send_header('X-Content-Type-Options','nosniff')
                self.end_headers()
                shutil.copyfileobj(model,self.wfile,length=65536)
            return
        p=Path('web')/name
        if not re.fullmatch(r'[\w-]+\.(?:html|css|js|png|webmanifest)',name) or not p.is_file():return self.send({},code=404)
        self.send(p.read_bytes(),{'.js':'application/javascript','.webmanifest':'application/manifest+json','.css':'text/css','.html':'text/html; charset=utf-8'}.get(p.suffix,'image/png'))
    def do_POST(self):
        try:self.handle_request()
        except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError):pass
        except ValueError as e:self.send({'error':str(e)[:120]},code=400)
        except Exception as e:
            print(self.path,type(e).__name__,flush=True)
            self.send({'error':'操作未完成，请检查连接或模型设置'},code=500)
    def handle_request(self):
        if not self.valid_host() or self.server==bootstrap or self.headers.get('X-Echo')!='1':return self.send({},code=403)
        origin=self.headers.get('Origin')
        if origin and origin!=('http://' if self.desktop else 'https://')+self.host:return self.send({},code=403)
        route=self.path
        owner=self.owner='local'
        fresh=False
        if PUBLIC:
            if route not in ('/state','/restore','/new','/save','/turn','/voice','/speak','/tone','/translate','/history','/remember','/forget','/delete'):
                return self.send({'error':'此操作仅限本机'},code=403)
            m=re.search(r'(?:^|;\s*)echo_user=([A-Za-z0-9_-]{32})(?:;|$)',self.headers.get('Cookie',''))
            if not m or not (USERS/m[1]/'echo.sqlite3').is_file():
                if route!='/state':return self.send({'reload':True,'error':'请重新连接'},code=409)
                fresh=True
                owner=self.owner=self.owner_cookie=secrets.token_urlsafe(24)
                init(owner)
            else:owner=self.owner=m[1]

        n=int(self.headers.get('Content-Length','0'))
        if not 0<=n<=(12000000 if route=='/restore' else 2400000):raise ValueError('音频太长')
        if route=='/tone' and PUBLIC:
            if not 2048<=n<=480000 or n%2:raise ValueError('发音片段长度有误')
            if not allow_device(owner):return self.send({'error':'请稍后再试'},code=429)
            features=ai.device_flow(self.rfile.read(n),self.headers.get('X-Echo-Voice'))
            half=self.headers.get('X-Echo-Format')=='fp16'
            if half:
                import numpy as np
                values=np.frombuffer(features,dtype='<f4')
                features=values.clip(-65504,65504).astype('<f2').tobytes()
            return self.send(features,'application/octet-stream',fp16=half)
        raw=self.rfile.read(n)
        binary=route in ('/voice','/sample')
        data={'id':self.headers.get('X-Chat','0'),'last':int(self.headers.get('X-Last','0'))} if binary else json.loads(raw or b'{}')
        if binary and (not n or n%2):raise ValueError('录音不完整')
        if not self.desktop and not PUBLIC:
            if route=='/pair':
                with serial:
                    pair['tries']=pair.get('tries',0)+1
                    if time.time()>pair.get('expiry',0) or pair['tries']>6 or not secrets.compare_digest(str(data.get('code')),pair['code']):raise ValueError('配对码错误或过期，请在电脑重新获取')
                    pair['expiry']=0
                    token=secrets.token_urlsafe(32)
                    with connection('local') as db:db.execute('insert into devices values(?)',(token,))
                return self.send({},cookie=token)
            match=re.search(r'(?:^|; )echo=([\w-]+)',self.headers.get('Cookie',''))
            with connection('local') as db:
                if not match or not db.execute('select 1 from devices where token=?',(match[1],)).fetchone():return self.send({'pair':True},code=401)
        i=int(data.get('id') or 0)
        if route=='/state':return self.send(state(i,self.desktop,owner)|dict(fresh=fresh))
        if route=='/lan' and self.desktop:return self.send(lan(data['enable']))
        if route=='/key' and self.desktop:
            k=data['key'].strip()
            if k and not re.fullmatch(r'sk-[a-zA-Z0-9_-]{16,}',k):raise ValueError('请填写 OpenAI 官方 API Key')
            ai.vault.save(ai.DATA,k)
            (ai.DATA/'gateway.enabled').unlink(missing_ok=True)
            return self.send(state(i,True))
        warning=''
        # Waiting for a long voice render must not lock the conversation database.
        if route=='/speak':
            with connection(owner) as db:c=config(db,i)
            if 'voice' in data:
                v=str(data['voice'])
                if v not in ('gpt1','gpt2'):raise ValueError('请选择 gpt1 或 gpt2 试听')
                ai.voice_sample({'voice':v},i)
                c={**c,'voice':v}
            if PUBLIC and c['voice'] in ('gpt1','gpt2') and self.headers.get('Accept')=='application/x-ndjson':
                return self.live_speech(i,str(data['text'])[:650],c,data.get('warmNext') is True)
            a=speech(owner,i,str(data['text'])[:650],c)
            self.send(a,'audio/wav')
            # During hands-free practice with on-device ASR, reuse playback
            # and listening time to load the base model for the next sentence.
            if PUBLIC and data.get('warmNext') is True and c['voice'] in ('gpt1','gpt2'):
                ai.warm_speaker()
            return
        with locks[hash((owner,i))%len(locks)]:
            if route=='/restore' and PUBLIC:
                restore(owner,data)
                return self.send(state(i,False,owner))
            if PUBLIC and route in ('/turn','/voice') and data.get('action')!='help':
                ip=self.headers.get('X-Forwarded-For','').split(',')[-1].strip() or self.client_address[0]
                if not allow(owner,ip):return self.send({'error':'本次练习额度已用完，请稍后再试'},code=429)
            if route=='/new':
                with connection(owner) as db:
                    if PUBLIC and db.execute('select count(*) from chats').fetchone()[0]>=100:raise ValueError('最多保留 100 位搭档')
                    i=create(db,profile({'cloud':PUBLIC or ai.gateway(),**data}))
            else:
                with connection(owner) as db:c=config(db,i)
                if route in ('/turn','/voice'):
                    if PUBLIC and self.headers.get('Accept')=='application/x-ndjson':
                        return self.live_turn(i,data,raw if binary else None)
                    warning=turn(i,data,raw if binary else None,self.owner)
                elif route=='/sample':
                    if not 3*32000<=n<=25*32000 or n%2:raise ValueError('请提供 3 到 25 秒的录音')
                    if np_peak(raw)<500:raise ValueError('录音声音太小，请重新选择')
                    ai.voice_path(i).write_bytes(raw)
                    c['voice']='sample'
                    with connection(owner) as db:db.execute('update chats set config=? where id=?',(json.dumps(c),i))
                elif route=='/translate':
                    with connection(owner) as db:
                        r=db.execute('select text,info from messages where cid=? and id=?',(i,int(data['mid']))).fetchone()
                        if not r:raise ValueError('这条消息不存在')
                        info=json.loads(r[1])
                        zh=info.get('zh') or ai.translate(r[0])
                        info['zh']=zh
                        db.execute('update messages set info=? where id=?',(json.dumps(info),int(data['mid'])))
                        return self.send(dict(zh=zh))
                elif route=='/history':
                    with connection(owner) as db:return self.send(history(db,i,60,int(data['before'])))
                else:
                    with connection(owner) as db:
                        if route=='/save':
                            c=profile(data,c)
                            if c['voice']=='sample' and not ai.voice_path(i).exists():raise ValueError('请先上传参考音色')
                            if c['voice'] in ('gpt1','gpt2'):ai.voice_sample(c,i)
                            db.execute('update chats set config=? where id=?',(json.dumps(c),i))
                        elif route=='/removeSample':
                            ai.voice_path(i).unlink(missing_ok=True)
                            if c['voice']=='sample':c['voice']='system'
                            db.execute('update chats set config=? where id=?',(json.dumps(c),i))
                        elif route=='/remember' and str(data['fact']).strip():
                            db.execute('insert or ignore into memory(cid,fact) values(?,?)',(i,str(data['fact']).strip()[:180]))
                        elif route=='/forget':db.execute('delete from memory where cid=? and id=?',(i,data['mid']))
                        elif route=='/delete':
                            if db.execute('select count(*) from chats').fetchone()[0]<=1:raise ValueError('请至少保留一个对话')
                            for table in ('memory','messages'):db.execute('delete from '+table+' where cid=?',(i,))
                            db.execute('delete from chats where id=?',(i,))
                            if not PUBLIC:ai.voice_path(i).unlink(missing_ok=True)
                            i=0
                        else:raise ValueError('无效操作')
        self.send(state(i,self.desktop,self.owner)|dict(warning=warning))

def np_peak(raw):
    return int(abs(ai.np.frombuffer(raw,ai.np.int16).astype('i')).max())

def run(open_page=False):
    if not PUBLIC:init('local')
    app=ThreadingHTTPServer((HOST,PORT),Handler)
    (ai.DATA/'pid').write_text(str(os.getpid()))
    if not PUBLIC and (ai.DATA/'paired').exists():
        try:lan(True,False)
        except Exception as e:print(type(e).__name__)
    print('Echo on http://127.0.0.1:'+str(PORT),flush=True)
    if open_page:
        import webbrowser
        threading.Thread(target=webbrowser.open,args=(f'http://127.0.0.1:{PORT}/',),daemon=True).start()
    try:app.serve_forever()
    except KeyboardInterrupt:pass
    finally:
        app.server_close()
        (ai.DATA/'pid').unlink(missing_ok=True)

if __name__=='__main__':run()



