"""Shared CUDA inference used inside a single-request GPU container."""
import base64
import os
from pathlib import Path


class CudaVoice:
    def __init__(self):
        import numpy as np
        import onnxruntime as ort
        from phonemizer.backend import EspeakBackend
        import public_engine as engine
        folder=Path('models/kokoro-en-v0_19')
        opts=ort.SessionOptions()
        opts.intra_op_num_threads=opts.inter_op_num_threads=1
        self.base=ort.InferenceSession(str(folder/'model.onnx'),sess_options=opts,
                                       providers=['CUDAExecutionProvider','CPUExecutionProvider'])
        if self.base.get_providers()[0]!='CUDAExecutionProvider':raise RuntimeError('GPU unavailable')
        engine._load_converter(cuda=True)
        self.frontend=EspeakBackend('en-us',preserve_punctuation=True,with_stress=True)
        self.vocab={s:int(n) for s,n in (line.rsplit(' ',1) for line in (folder/'tokens.txt').read_text().splitlines())}
        self.style=np.fromfile(folder/'voices.bin',dtype='<f4').reshape(11,-1,256)[0]
        tones=np.frombuffer(base64.b64decode(os.environ['ECHO_TONES'],validate=True),'<f4').reshape(2,256)
        if not np.isfinite(tones).all():raise RuntimeError('Invalid tone profiles')
        self.refs=dict(zip(('gpt1','gpt2'),tones[:,None,:]))
        print('Echo GPU models ready',flush=True)

    def speak(self,text,voice):
        import numpy as np
        import public_engine as engine
        for part in engine.phrases(text):
            ipa=self.frontend.phonemize([part],strip=True,njobs=1)[0]
            ids=[self.vocab[s] for s in ipa if s in self.vocab]
            if not 0<len(ids)<=510:raise ValueError('Invalid phrase length')
            samples=self.base.run(None,{'tokens':np.array([[0,*ids,0]],dtype='int64'),
                'style':self.style[len(ids)-1][None,:],'speed':np.ones(1,dtype='f4')})[0].reshape(-1)
            if not samples.size or not np.isfinite(samples).all():raise RuntimeError('Empty speech')
            yield engine._timbre_convert(samples,24000,self.refs[voice])
