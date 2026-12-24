"""Aliyun Function Compute custom container. Receive only preset and text."""
import base64
import hmac
import os
import threading
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse
from gpu_model import CudaVoice

app=FastAPI(docs_url=None,redoc_url=None,openapi_url=None,redirect_slashes=False)
_model=None
_busy=threading.Lock()


def load_model():
    global _model
    if _model is None:_model=CudaVoice()
    return _model


def authorize(request):
    token=os.environ.get('ECHO_GPU_TOKEN','')
    supplied=request.headers.get('x-echo-auth','')
    if len(token)<32 or not hmac.compare_digest(supplied.encode(),token.encode()):
        raise HTTPException(403)


@app.get('/healthz')
def health():
    return {'ok':True}


@app.post('/ready')
def ready(request:Request):
    authorize(request)
    if not _busy.acquire(blocking=False):raise HTTPException(429)
    try:
        load_model()
        return {'ready':True,'provider':'CUDA'}
    finally:_busy.release()


def parts(text,voice):
    with _busy:
        for clip in load_model().speak(text,voice):
            yield base64.b64encode(clip)+b'\n'


@app.post('/')
async def speak(request:Request):
    authorize(request)
    body=bytearray()
    async for chunk in request.stream():
        if len(body)+len(chunk)>8192:raise HTTPException(413)
        body.extend(chunk)
    import json
    try:data=json.loads(body)
    except (ValueError,RecursionError):raise HTTPException(400)
    if not isinstance(data,dict) or set(data)!={'text','voice'}:raise HTTPException(400)
    text,voice=data['text'],data['voice']
    if voice not in ('gpt1','gpt2') or not isinstance(text,str) or not 0<len(text.strip())<=650:
        raise HTTPException(400)
    if _busy.locked():raise HTTPException(429)
    return StreamingResponse(parts(text,voice),media_type='application/octet-stream',
                             headers={'Cache-Control':'private, no-store, no-transform','X-Accel-Buffering':'no'})
