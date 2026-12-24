set -eu
pip install --no-cache-dir -r requirements.txt
mkdir -p models
curl -fsSL --retry 3 --max-time 180 https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip -o /tmp/vosk.zip
python -m zipfile -e /tmp/vosk.zip models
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
