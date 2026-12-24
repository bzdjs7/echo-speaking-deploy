# Third-party model notices

- On-device English recognition uses [vosk-browser 0.0.8](https://github.com/ccoreilly/vosk-browser) and [Vosk small English US 0.15](https://alphacephei.com/vosk/models), under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0).

- Speech synthesis uses the English Kokoro INT8 model, downloaded from the sherpa-onnx kokoro-int8-en-v0_19 release. The model is covered by Apache License 2.0.
- The optional GPU workers use the matching kokoro-en-v0_19 full precision model (Apache License 2.0), phonemizer and eSpeak NG (GPL v3 or later), and ONNX Runtime (MIT).
- Voice conversion uses OpenVoice V2 models from OpenVoiceOS. See the model repository for its MIT License.
- Device acceleration uses [ONNX Runtime Web 1.23.2](https://github.com/microsoft/onnxruntime/blob/v1.23.2/LICENSE) (MIT), the public Kokoro US English lexicon and a speaker-independent portion of the OpenVoice V2 decoder.
- User-provided voice-reference features are injected through a private deployment secret. They are excluded from this repository and its release history.
