set -eu
pip install --no-cache-dir -r requirements.txt
mkdir -p models
curl -fsSL --retry 3 --max-time 180 https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip -o /tmp/vosk.zip
python -m zipfile -e /tmp/vosk.zip models
# Serve the same English recognizer to the browser. A failed optional download
# must not prevent the existing server recognition path from starting.
if curl -fsSL --retry 2 --max-time 40 https://registry.npmjs.org/vosk-browser/-/vosk-browser-0.0.8.tgz -o /tmp/vosk-browser.tgz &&
   echo 'fd16fc7e64c935d7a79cf07c8f67d84232b6485376a59144af8a234979a9a4b4  /tmp/vosk-browser.tgz' | sha256sum -c -; then
  python prepare_recognition.py /tmp/vosk-browser.tgz
  tar --format=ustar -czf models/english-015.tar.gz -C models vosk-model-small-en-us-0.15
fi
base='https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models'
curl -fsSL --retry 3 --max-time 240 "$base/kokoro-int8-en-v0_19.tar.bz2" -o /tmp/kokoro.tar.bz2
tar -xjf /tmp/kokoro.tar.bz2 -C models
rm -f /tmp/kokoro.tar.bz2
curl -fsSL --retry 3 --max-time 120 "$base/lexicon-en-us.txt" -o models/lexicon-en-us.txt
base='https://huggingface.co/OpenVoiceOS-Model-Exports/openvoice-v2/resolve/34d010c192c97f763207f488f6057fd07fee42ad'
mkdir -p models/tone
for n in tone_ref_encoder.onnx tone_converter.onnx; do curl -fsSL --retry 3 --max-time 180 "$base/$n" -o "models/tone/$n"; done
test -s models/vosk-model-small-en-us-0.15/am/final.mdl
test -s models/kokoro-int8-en-v0_19/model.int8.onnx
test -s models/lexicon-en-us.txt
test -s models/tone/tone_converter.onnx
python prepare_speech.py
curl -fsSL --retry 3 --max-time 120 https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.23.2.tgz -o /tmp/ortweb.tgz
echo '0b8707d7efab9a2bea63564d66cad79e897cfd0bd627e5ae000488ffc1c45c7d  /tmp/ortweb.tgz' | sha256sum -c -
python -m pip install --no-cache-dir --target /tmp/echo-build 'onnx==1.20.1'
PYTHONPATH=/tmp/echo-build python prepare_browser.py models/kokoro-int8-en-v0_19 models/lexicon-en-us.txt /tmp/ortweb.tgz models/tone/tone_converter.onnx
python prepare_replies.py || echo "Optional reply preparation failed, using live synthesis"
