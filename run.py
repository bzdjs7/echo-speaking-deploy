import os,sys,importlib.util
import base64
from pathlib import Path
ROOT=Path(__file__).resolve().parent
os.environ.update(ECHO_PUBLIC='1',ECHO_HOST='0.0.0.0',ECHO_PORT=os.environ.get('PORT','10000'),ECHO_DATA='/tmp/echo-data')
sys.path.insert(0,str(ROOT))
try:
 p=Path('/etc/secrets/echo-gateway')
 if p.exists():os.environ['OPENAI_API_KEY']=p.read_text().strip()
except OSError:pass
os.environ.setdefault('OPENAI_BASE_URL','https://api.aixhub.vip')
os.chdir(ROOT)
es=importlib.util.spec_from_file_location('engine',ROOT/'public_engine.py')
engine=importlib.util.module_from_spec(es)
sys.modules['engine']=engine
es.loader.exec_module(engine)
raw=os.environ.get('ECHO_TONES','')
features=base64.b64decode(raw,validate=True)
if len(features)!=2048:raise RuntimeError('ECHO_TONES must contain both 256-value voices')
import numpy as np
vectors=np.frombuffer(features,dtype='<f4').reshape(2,256)
if not np.isfinite(vectors).all():raise RuntimeError('Invalid ECHO_TONES payload')
tone_dir=ROOT/'data'/'tones'
tone_dir.mkdir(parents=True,exist_ok=True)
for voice,vector in zip(('gpt1','gpt2'),vectors):np.save(tone_dir/f'{voice}.npy',vector[None,:])
ss=importlib.util.spec_from_file_location('public_server',ROOT/'public_server.py')
server=importlib.util.module_from_spec(ss)
ss.loader.exec_module(server)
import threading
from network_check import check
threading.Thread(target=check, daemon=True).start()
server.run()
