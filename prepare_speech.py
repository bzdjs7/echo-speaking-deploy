"""Pre-optimize Kokoro at build time. Verify the exact production loader, without inference."""
from pathlib import Path
import subprocess
import sys
import time

folder=Path('models/kokoro-int8-en-v0_19')
optimized=folder/'model.int8.ort'

def prepare():
    import onnxruntime as ort
    opts=ort.SessionOptions()
    opts.intra_op_num_threads=opts.inter_op_num_threads=1
    opts.graph_optimization_level=ort.GraphOptimizationLevel.ORT_ENABLE_EXTENDED
    opts.optimized_model_filepath=str(optimized)
    ort.InferenceSession(str(folder/'model.int8.onnx'),opts,providers=['CPUExecutionProvider'])

def check():
    import public_engine as engine
    start=time.monotonic()
    engine._load_speaker()
    if engine.tts.sample_rate!=24000 or engine.tts.num_speakers!=11:
        raise RuntimeError('Unexpected model')
    print('Kokoro load check',round(time.monotonic()-start,3),'seconds',flush=True)

if __name__=='__main__':
    if len(sys.argv)>1:
        if sys.argv[1]=='prepare':prepare()
        else:check()
    else:
        for step in ('prepare','check'):
            result=subprocess.run([sys.executable,__file__,step])
            if result.returncode:
                optimized.unlink(missing_ok=True)
                print('Using original ONNX graph')
                subprocess.run([sys.executable,__file__,'check'],check=True)
                break
        else:print('Kokoro optimized graph ready')
