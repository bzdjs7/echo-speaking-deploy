"""Prepare short preset utterances in the private Render build directory."""
import base64
import os
import numpy as np
import public_engine as engine


def prepare():
    raw=os.getenv('ECHO_TONES','')
    if not raw:
        print('No build-time voices, using live synthesis')
        return
    voices=np.frombuffer(base64.b64decode(raw,validate=True),dtype='<f4').reshape(2,256)
    if not np.isfinite(voices).all():raise ValueError('Invalid voices')
    lines=sorted(engine.QUICK_LINES)
    bases=[engine._base_speech(line.replace(' or ',' ore ')) for line in lines]
    engine._release_speech_models()
    for line,(samples,rate) in zip(lines,bases):
        for name,features in zip(('gpt1','gpt2'),voices):
            path=engine.clip_path(name,line)
            path.parent.mkdir(exist_ok=True)
            wav=engine._timbre_convert(samples,rate,features[None,:])
            if len(wav)<2048 or not np.any(np.frombuffer(wav[44:],dtype='<i2')):
                raise ValueError('Empty quick clip')
            path.write_bytes(wav)
    print('Quick replies ready:',len(lines),'per voice')


if __name__=='__main__':
    prepare()
