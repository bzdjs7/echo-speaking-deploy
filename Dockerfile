FROM nvidia/cuda:12.6.3-cudnn-runtime-ubuntu24.04
WORKDIR /srv/echo
ENV PYTHONUTF8=1 PYTHONUNBUFFERED=1 ECHO_DATA=/tmp/echo OMP_NUM_THREADS=1
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    curl ca-certificates espeak-ng libgomp1 bzip2 python3-venv && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/voice && /opt/voice/bin/pip install --no-cache-dir \
    'numpy>=2,<3' 'requests>=2.32.4,<3' onnxruntime-gpu==1.23.2 phonemizer==3.3.0 \
    'fastapi>=0.115,<1' 'uvicorn>=0.34,<1'
RUN set -eu; mkdir -p models/tone; \
    curl -fsSL --retry 3 https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-en-v0_19.tar.bz2 -o /tmp/model.tar.bz2; \
    echo "912804855a04745fa77a30be545b3f9a5d15c4d66db00b88cbcd4921df605ac7  /tmp/model.tar.bz2" | sha256sum -c -; \
    tar -xjf /tmp/model.tar.bz2 -C models; test -s models/kokoro-en-v0_19/model.onnx; rm /tmp/model.tar.bz2; \
    base=https://huggingface.co/OpenVoiceOS-Model-Exports/openvoice-v2/resolve/34d010c192c97f763207f488f6057fd07fee42ad; \
    for n in tone_ref_encoder.onnx tone_converter.onnx; do curl -fsSL --retry 3 "$base/$n" -o "models/tone/$n"; done; \
    echo "3dd4918cab90e1acf7fa5c6f7539c27710e7a3cdfba550468c5ea49399178bf7  models/tone/tone_ref_encoder.onnx" | sha256sum -c -; \
    echo "7d7ee834c230037ead5cd6b64d44fcd842fbab5cd4cf6fe3ab381fad763325e9  models/tone/tone_converter.onnx" | sha256sum -c -
COPY public_engine.py vault.py gpu_model.py aliyun_worker.py ./
EXPOSE 9000
CMD ["/opt/voice/bin/python","-m","uvicorn","aliyun_worker:app","--host","0.0.0.0","--port","9000","--workers","1","--no-access-log"]
