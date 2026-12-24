set -eu
pip install --no-cache-dir -r requirements.txt
mkdir -p models
curl -fsSL --retry 3 --max-time 180 https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip -o /tmp/vosk.zip
python -m zipfile -e /tmp/vosk.zip models
base='https://huggingface.co/csukuangfj2/sherpa-onnx-pocket-tts-int8-2026-01-26/resolve/main'
mkdir -p models/pocket models/tone
for n in lm_flow.int8.onnx lm_main.int8.onnx encoder.onnx decoder.int8.onnx text_conditioner.onnx vocab.json token_scores.json; do curl -fsSL --retry 3 --max-time 180 "$base/$n" -o "models/pocket/$n"; done
base='https://huggingface.co/OpenVoiceOS-Model-Exports/openvoice-v2/resolve/34d010c192c97f763207f488f6057fd07fee42ad'
for n in tone_ref_encoder.onnx tone_converter.onnx; do curl -fsSL --retry 3 --max-time 180 "$base/$n" -o "models/tone/$n"; done
test -s models/vosk-model-small-en-us-0.15/am/final.mdl
test -s models/pocket/lm_main.int8.onnx
test -s models/tone/tone_converter.onnx
