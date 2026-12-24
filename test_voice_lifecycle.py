"""Exercise speech-model lifecycle with mocked inference, without generating audio."""
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch

os.environ.setdefault('ECHO_DATA', tempfile.mkdtemp(prefix='echo-lifecycle-'))
import public_engine as engine


class ModelLifecycleTests(unittest.TestCase):
    def test_public_reuses_model_but_not_decoder(self):
        from unittest.mock import Mock
        vosk=Mock()
        vosk.KaldiRecognizer.return_value.FinalResult.return_value='{"text":"test"}'
        with patch.dict(sys.modules,vosk=vosk),patch.dict(os.environ,ECHO_PUBLIC='1'):
            engine.warm_recognizer()
            engine.transcribe(b'\0\0')
            engine.transcribe(b'\0\0')
            self.assertEqual(vosk.Model.call_count,1)
            self.assertEqual(vosk.KaldiRecognizer.call_count,2)
            engine._release_speech_models()
            self.assertIsNone(engine.asr)

    def setUp(self):
        engine.tts = engine.vc_ref = engine.vc_converter = engine.asr = None

    def tearDown(self):
        engine.tts = engine.vc_ref = engine.vc_converter = engine.asr = None

    def fake_sherpa(self, fail=False):
        def load(config):
            self.assertIsNone(engine.vc_ref, 'Reference encoder retained across turns')
            self.assertIsNone(engine.vc_converter, 'Voice converter retained across turns')
            self.assertIsNone(engine.asr, 'Recognizer overlaps TTS memory')
            def generate(text, config):
                if fail:
                    raise RuntimeError('mock generation failed')
                return types.SimpleNamespace(samples=[0.0] * 1024, sample_rate=24000)
            return types.SimpleNamespace(generate=generate)
        return types.SimpleNamespace(
            OfflineTtsConfig=lambda: types.SimpleNamespace(model=types.SimpleNamespace()),
            OfflineTtsKokoroModelConfig=lambda *a, **k: object(),
            OfflineTts=load,
            GenerationConfig=types.SimpleNamespace,
        )

    def test_consecutive_voices_release_every_model(self):
        engine.asr = object()
        def convert(samples, rate, reference):
            self.assertIsNone(engine.tts)
            engine.vc_ref, engine.vc_converter = object(), object()
            return b'existing-audio-fixture'
        with patch.dict(sys.modules, sherpa_onnx=self.fake_sherpa()), \
                patch.object(engine, 'voice_sample', return_value=Path('gpt1.npy')), \
                patch.object(engine, '_timbre_convert', side_effect=convert):
            for voice in ('gpt1', 'gpt2', 'gpt1'):
                self.assertEqual(engine.render_voice(1, 'Fixture text', {'voice': voice}), b'existing-audio-fixture')
                self.assertIsNone(engine.vc_ref)
                self.assertIsNone(engine.vc_converter)

    def test_prewarmed_model_and_shared_base_preserve_both_target_voices(self):
        from unittest.mock import Mock
        sherpa=self.fake_sherpa()
        sherpa.OfflineTts=Mock(wraps=sherpa.OfflineTts)
        def convert(samples,rate,ref):
            self.assertIsNone(engine.tts)
            return ref
        with patch.dict(sys.modules,sherpa_onnx=sherpa),patch.object(engine,'_base_prompts',{}), \
                patch.object(engine,'voice_sample',side_effect=lambda c,i:c['voice']), \
                patch.object(engine,'_timbre_convert',side_effect=convert):
            engine.warm_speaker()
            engine.warm_speaker()
            for v in ('gpt1','gpt2'):
                self.assertEqual(engine.render_voice(1,'Hey, how’s your day going?',{'voice':v}),v)
            sherpa.OfflineTts.assert_called_once()
            self.assertIsNone(engine.tts)
            engine.render_voice(1,'Private test line',{'voice':'gpt2'})
            self.assertNotIn('Private test line',engine._base_prompts)

    def test_conversion_failure_releases_converter(self):
        def convert(*args):
            engine.vc_ref, engine.vc_converter = object(), object()
            raise RuntimeError('mock conversion failed')
        with patch.dict(sys.modules, sherpa_onnx=self.fake_sherpa()), \
                patch.object(engine, 'voice_sample', return_value=Path('gpt2.npy')), \
                patch.object(engine, '_timbre_convert', side_effect=convert):
            with self.assertRaisesRegex(RuntimeError, 'mock conversion'):
                engine.render_voice(1, 'Fixture text', {'voice': 'gpt2'})
        self.assertIsNone(engine.tts)
        self.assertIsNone(engine.vc_ref)
        self.assertIsNone(engine.vc_converter)

    def test_generation_failure_releases_tts(self):
        with patch.dict(sys.modules, sherpa_onnx=self.fake_sherpa(fail=True)):
            with self.assertRaisesRegex(RuntimeError, 'mock generation'):
                engine.render_voice(1, 'Fixture text', {'voice': 'gpt2'})
        self.assertIsNone(engine.tts)

    def test_chunks_keep_all_words_and_bound_model_input(self):
        text='Hello, this is an existing text fixture. ' * 9
        chunks=engine._speech_chunks(text)
        self.assertEqual(' '.join(chunks),' '.join(text.split()))
        self.assertTrue(all(len(chunk.split())<=12 for chunk in chunks))

    def test_stream_segments_share_one_model_load_and_keep_punctuation(self):
        from unittest.mock import Mock
        line='I met Dr. Lee. Have you ever visited her office?'
        self.assertEqual(engine.phrases(line),['I met Dr. Lee.','Have you ever visited her office?'])
        sherpa=self.fake_sherpa()
        sherpa.OfflineTts=Mock(wraps=sherpa.OfflineTts)
        with patch.dict(sys.modules,sherpa_onnx=sherpa),patch.object(engine,'voice_sample'), \
                patch.object(engine,'_timbre_convert',return_value=b'fixture') as convert:
            self.assertEqual(list(engine.cpu_stream(1,line,{'voice':'gpt2'})),[b'fixture']*2)
            sherpa.OfflineTts.assert_called_once()
            self.assertEqual(convert.call_count,2)
            self.assertIsNone(engine.tts)
            self.assertFalse(engine.voice_lock.locked())

    def test_recognition_releases_model_before_voice(self):
        class Recognizer:
            def __init__(self,*args):pass
            def SetWords(self,*args):pass
            def AcceptWaveform(self,*args):pass
            def FinalResult(self):return '{"text":"existing fixture","result":[]}'
        vosk=types.SimpleNamespace(SetLogLevel=lambda *args:None,Model=lambda *args:object(),KaldiRecognizer=Recognizer)
        engine.vc_ref=engine.vc_converter=object()
        with patch.dict(sys.modules,vosk=vosk):
            self.assertEqual(engine.transcribe(b'\0\0'),('existing fixture',[]))
        self.assertIsNone(engine.asr)
        self.assertIsNone(engine.vc_converter)
        self.assertIs(engine.recognition_lock,engine.voice_lock)


if __name__ == '__main__':
    unittest.main()
