"""Deploy from this directory with Modal. Keep GPT and storage on Render."""
import base64
import hmac
import os

import modal

app=modal.App('echo-speaking-voice')
relay_image=modal.Image.debian_slim(python_version='3.12').pip_install('fastapi[standard]>=0.115,<1')
image=(
    modal.Image.from_registry('nvidia/cuda:12.6.3-cudnn-runtime-ubuntu22.04',add_python='3.12')
    .apt_install('curl','bzip2','espeak-ng','libgomp1')
    .pip_install('numpy>=2,<3','requests>=2.32.4,<3','onnxruntime-gpu==1.23.2','phonemizer==3.3.0')
    .run_commands(
        'mkdir -p /root/models/tone',
        'curl -fsSL --retry 3 https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-en-v0_19.tar.bz2 -o /tmp/model.tar.bz2',
        'echo "912804855a04745fa77a30be545b3f9a5d15c4d66db00b88cbcd4921df605ac7  /tmp/model.tar.bz2" | sha256sum -c -',
        'tar -xjf /tmp/model.tar.bz2 -C /root/models && test -s /root/models/kokoro-en-v0_19/model.onnx && rm /tmp/model.tar.bz2',
        *['curl -fsSL --retry 3 https://huggingface.co/OpenVoiceOS-Model-Exports/openvoice-v2/resolve/34d010c192c97f763207f488f6057fd07fee42ad/'+name+' -o /root/models/tone/'+name+
          ' && echo "'+digest+'  /root/models/tone/'+name+'" | sha256sum -c -' for name,digest in (
            ('tone_ref_encoder.onnx','3dd4918cab90e1acf7fa5c6f7539c27710e7a3cdfba550468c5ea49399178bf7'),
            ('tone_converter.onnx','7d7ee834c230037ead5cd6b64d44fcd842fbab5cd4cf6fe3ab381fad763325e9'))])
    .add_local_file('public_engine.py','/root/public_engine.py')
    .add_local_file('gpu_model.py','/root/gpu_model.py')
    .add_local_file('vault.py','/root/vault.py')
)

@app.cls(image=image,gpu='L4',cpu=1,memory=3072,min_containers=0,max_containers=1,
         scaledown_window=45,timeout=65,retries=0,secrets=[modal.Secret.from_name('echo-private-tones')])
class Voice:
    @modal.enter()
    def load(self):
        from gpu_model import CudaVoice
        self.model=CudaVoice()

    @modal.method()
    def speak(self,text,voice):
        yield from self.model.speak(text,voice)

# Authenticate on CPU before any GPU allocation. There is no public GPU URL.
@app.function(image=relay_image,secrets=[modal.Secret.from_name('echo-render-auth')],
              min_containers=0,max_containers=1,scaledown_window=30,timeout=85)
@modal.asgi_app()
def relay():
    from fastapi import FastAPI,Request,HTTPException
    from fastapi.responses import StreamingResponse
    api=FastAPI(docs_url=None,redoc_url=None,openapi_url=None)

    @api.post('/')
    async def speak(request:Request):
        token=os.environ['ECHO_GPU_TOKEN']
        if len(token)<32 or not hmac.compare_digest(request.headers.get('authorization','').encode(),('Bearer '+token).encode()):
            raise HTTPException(403)
        if not 0<int(request.headers.get('content-length','0'))<=8192:raise HTTPException(413)
        payload=await request.json()
        voice=payload.get('voice')
        text=payload.get('text')
        if voice not in ('gpt1','gpt2') or not isinstance(text,str) or not 0<len(text.strip())<=650:
            raise HTTPException(400)
        async def chunks():
            async for clip in Voice().speak.remote_gen.aio(text,voice):
                yield base64.b64encode(clip)+b'\n'
        return StreamingResponse(chunks(),media_type='application/octet-stream',
                                 headers={'Cache-Control':'private, no-store, no-transform'})
    return api
