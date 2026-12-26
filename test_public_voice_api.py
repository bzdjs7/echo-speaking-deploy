"""Exercise public voice selection with silent fixture bytes and mocked inference."""
import importlib
import base64
import json
import os
import sys
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

import requests
import public_engine as engine


class PublicVoiceApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory(prefix='echo-voice-api-')
        cls.original_data=engine.DATA
        engine.DATA=Path(cls.tmp.name)
        with patch.dict(os.environ,ECHO_PUBLIC='1'),patch.dict(sys.modules,engine=engine):
            cls.server_module=importlib.import_module('public_server')
        cls.http=ThreadingHTTPServer(('127.0.0.1',0),cls.server_module.Handler)
        cls.thread=threading.Thread(target=cls.http.serve_forever,daemon=True)
        cls.thread.start()
        cls.url='http://127.0.0.1:'+str(cls.http.server_port)

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown()
        cls.http.server_close()
        cls.thread.join(timeout=3)
        engine.DATA=cls.original_data
        cls.tmp.cleanup()

    def setUp(self):
        self.session=requests.Session()
        self.session.trust_env=False
        self.session.headers.update({'X-Echo':'1','Host':'echo.test','Origin':'https://echo.test'})
        r=self.session.post(self.url+'/state',json={'id':1},timeout=5)
        self.assertEqual(r.status_code,200)
        self.session.headers['Cookie']='echo_user='+r.cookies['echo_user']

    def tearDown(self):
        self.session.close()

    def test_private_audio_is_scoped_and_public_openings_reused(self):
        server=self.server_module
        server._clips.clear()
        with patch.object(engine,'render_voice',side_effect=lambda i,text,c:c['voice'].encode()) as render:
            for owner in ('alice','alice','bob'):
                for voice in ('gpt1','gpt2'):
                    for text in ('Hey, how’s your day going?', 'My private reply.'):
                        self.assertEqual(server.speech(owner,1,text,{'voice':voice}),voice.encode())
            self.assertEqual(render.call_count,6)
            server.speech('bob',2,'My private reply.',{'voice':'gpt1'})
            self.assertEqual(render.call_count,7)
        server._clips.clear()

    def test_pending_speech_is_shared_and_errors_are_retryable(self):
        from concurrent.futures import ThreadPoolExecutor
        server=self.server_module
        gate=threading.Event()
        entered=threading.Event()
        def render(*args):
            entered.set()
            gate.wait(3)
            return b'fixture'
        args=('alice',1,'testing cache',{'voice':'gpt1'})
        with patch.object(engine,'render_voice',side_effect=[ValueError('failure')]):
            with self.assertRaises(ValueError):server.speech(*args)
        with patch.object(engine,'render_voice',side_effect=render) as render_mock,ThreadPoolExecutor(2) as pool:
            first=pool.submit(server.speech,*args)
            self.assertTrue(entered.wait(1))
            second=pool.submit(server.speech,*args)
            gate.set()
            self.assertEqual(first.result(2),second.result(2))
            render_mock.assert_called_once()
        self.assertFalse(server._rendering)
        server._clips.clear()

    def test_live_text_and_voice(self):
        def mock_cloud(c,hist,notes,user,pcm,target,action,emit):
            emit({'en':'How was your walk?'})
            return {'en':'How was your walk?','zh':'散步怎么样？'}
        with patch.object(engine,'gateway',return_value=True),patch.object(engine,'key',return_value='test'), \
                patch.object(engine,'transcribe',return_value=('I took a walk',[])),patch.object(engine,'cloud',side_effect=mock_cloud):
            for path in ('/turn','/voice'):
                headers={'Accept':'application/x-ndjson','X-Chat':'1'}
                kwargs={'json':{'id':1,'text':'I took a walk'}} if path=='/turn' else {'data':b'\0\0'}
                r=self.session.post(self.url+path,headers=headers,timeout=4,**kwargs)
                self.assertIn('application/x-ndjson',r.headers['Content-Type'])
                rows=[json.loads(line) for line in r.iter_lines()]
                if path=='/voice':self.assertEqual(rows[1]['heard'],'I took a walk')
                self.assertEqual(rows[-2]['en'],rows[-1]['result']['messages'][-1]['text'])
                self.assertEqual(rows[-1]['result']['messages'][-1]['kind'],'GPT')

    def test_busy_gateway_does_not_add_demo_to_history(self):
        err=requests.HTTPError()
        err.response=requests.Response()
        err.response.status_code=429
        with patch.object(engine,'key',return_value='fixture'),patch.object(engine,'cloud',side_effect=err):
            r=self.session.post(self.url+'/turn',json={'id':1,'text':'I took a walk'},
                                headers={'Accept':'application/x-ndjson'},timeout=4)
            self.assertIn('限流',json.loads(r.content.splitlines()[-1])['error'])
        state=self.session.post(self.url+'/state',json={'id':1},timeout=4).json()
        self.assertEqual(len(state['messages']),1)

    def test_quick_prefix_matches_voice_and_complete_sentences_only(self):
        line="That makes sense."
        path=engine.clip_path
        def fixture(voice,text):return Path(self.tmp.name)/path(voice,text).name
        with patch.object(engine,'clip_path',side_effect=fixture):
            for v in ('gpt1','gpt2'):
                fixture(v,line).write_bytes(v.encode())
                self.assertEqual(engine.quick_audio(v,line+" What did you do?"),
                                 [{'text':line,'wav':base64.b64encode(v.encode()).decode()}])
                fixture(v,"How did it go?").write_bytes(b'question')
                pair=engine.quick_audio(v,line+' How did it go?')
                self.assertEqual([clip['text'] for clip in pair],[line,'How did it go?'])
                self.assertEqual(base64.b64decode(pair[1]['wav']),b'question')
                fixture(v,"I can see why.").write_bytes(b'reaction')
                three=engine.quick_audio(v,line+" I can see why. How did it go?")
                self.assertEqual([clip['text'] for clip in three],[line,"I can see why.","How did it go?"])
                self.assertFalse(engine.quick_audio(v,"That makes sense to me."))
                self.assertFalse(engine.quick_audio(v,"Hi! "+line))

    def test_deepseek_stream_retries_only_before_speaking(self):
        from unittest.mock import MagicMock
        def response(parts):
            r=MagicMock()
            r.__enter__.return_value=r
            r.headers={'Content-Type':'text/event-stream'}
            r.iter_lines.return_value=[b'data: '+json.dumps({'choices':[{'delta':{'content':p}}]}).encode() for p in parts]
            return r
        partial=response(['{"en":"incomp'])
        full=response([])
        full.json.return_value={'choices':[{'message':{'content':'{"en":"Good morning!"}'}}]}
        emitted=[]
        with patch.dict(os.environ,DEEPSEEK_API_KEY='fixture'),patch.object(requests,'post',side_effect=[
                response(['{"en":"That makes',' sense.",','"zh":"']),partial,full]) as post:
            def ask():return engine.call([],emit=emitted.append,provider_override='deepseek')
            self.assertEqual(ask(),{'en':'That makes sense.'})
            self.assertEqual(emitted,[{'en':'That makes sense.'}])
            self.assertEqual(ask(),{'en':'Good morning!'})
            self.assertEqual([c.kwargs['stream'] for c in post.call_args_list],[True,True,False])
            self.assertEqual(len(emitted),1)

    def test_reply_before_metadata(self):
        events=[]
        def lines(chunk_size):
            for text in ['{"en":"Say \\"','hi\\".",','"zh":"打招呼"}']:
                yield b'data: '+json.dumps({'choices':[{'delta':{'content':text}}]}).encode()
                if text.endswith(','):self.assertEqual(events,[{'en':'Say "hi".'}])
        response=type('Stream',(),{'headers':{'Content-Type':'text/event-stream'},'iter_lines':staticmethod(lines)})()
        result=json.loads(engine.read_reply(response,events.append))
        self.assertEqual(result['zh'],'打招呼')
        self.assertEqual(len(events),1)

    def test_broken_metadata_retains_english(self):
        def lines(chunk_size):
            yield b'data: '+json.dumps({'choices':[{'delta':{'content':'{"en":"Hey!",'}}]}).encode()
            raise requests.ConnectionError()
        response=type('Stream',(),{'headers':{'Content-Type':'text/event-stream'},'iter_lines':staticmethod(lines)})()
        self.assertEqual(json.loads(engine.read_reply(response,lambda e:None)),{'en':'Hey!'})

    def test_both_voices_can_be_previewed_without_saving_character(self):
        fixture=engine.wave_bytes(b'\0\0'*160)
        with patch.object(engine,'voice_sample',return_value=Path('fixture.npy')), \
                patch.object(engine,'render_voice',return_value=fixture) as render:
            for voice in ('gpt1','gpt2'):
                r=self.session.post(self.url+'/speak',json={'id':1,'voice':voice,'text':'fixture'},timeout=5)
                self.assertEqual(r.status_code,200)
                self.assertEqual(r.headers['Content-Type'],'audio/wav')
                self.assertEqual(r.content,fixture)
                self.assertEqual(render.call_args.args[2]['voice'],voice)
        state=self.session.post(self.url+'/state',json={'id':1},timeout=5).json()
        self.assertEqual(state['chats'][0]['voice'],'system')

    def test_invalid_voice_cannot_reach_inference(self):
        with patch.object(engine,'render_voice') as render:
            r=self.session.post(self.url+'/speak',json={'id':1,'voice':'../../private','text':'fixture'},timeout=5)
            self.assertEqual(r.status_code,400)
            render.assert_not_called()

    def test_device_only_receives_public_assets_and_per_phrase_features(self):
        for file in ('private-flow.onnx','tone_converter.onnx','gpt1.npy','gpt2.npy','voices.bin'):
            self.assertEqual(self.session.get(self.url+'/'+file,timeout=3).status_code,404)
        r=self.session.get(self.url+'/pronunciation.js',timeout=3)
        self.assertIn('wasm-unsafe-eval',r.headers['Content-Security-Policy'])
        with patch.object(engine,'prepare_flow'),patch.object(engine,'voice_sample') as ref, \
                patch.object(engine,'_voice_features',return_value=engine.np.zeros((1,192,8))) as run:
            for voice in ('gpt1','gpt2','unknown'):
                r=self.session.post(self.url+'/tone',headers={'X-Echo-Voice':voice},data=bytes(4096),timeout=5)
                if voice=='unknown':self.assertEqual(r.status_code,400)
                else:
                    self.assertEqual(len(r.content),192*8*4)
                    self.assertEqual(ref.call_args.args[0]['voice'],voice)
            self.assertEqual(run.call_count,2)

    def test_stream_flushes_first_phrase_and_caches_whole_line(self):
        second=threading.Event()
        fixture=engine.wave_bytes(b'\0\0'*32,22050)
        def segments(*args):
            yield 'gpu',fixture
            if not second.wait(3):raise AssertionError('first clip was buffered')
            yield 'gpu',fixture
        data={'id':1,'voice':'gpt2','text':'Really good. How about tomorrow?'}
        headers={'Accept':'application/x-ndjson'}
        with patch.object(engine,'voice_sample'),patch.object(engine,'speech_stream',side_effect=segments) as render:
            with self.session.post(self.url+'/speak',json=data,headers=headers,stream=True,timeout=5) as r:
                lines=(json.loads(line) for line in r.iter_lines(chunk_size=1))
                self.assertEqual(next(lines)['stage'],'rendering')
                self.assertEqual(base64.b64decode(next(lines)['audio']),fixture)
                second.set()
                self.assertEqual(next(lines)['device'],'gpu')
                self.assertEqual(next(lines)['result']['parts'],2)
            replay=self.session.post(self.url+'/speak',json=data,headers=headers,timeout=5)
            rows=[json.loads(line) for line in replay.iter_lines()]
            self.assertEqual(rows[1]['device'],'cache')
            self.assertEqual(base64.b64decode(rows[1]['audio']),engine.wave_bytes(b'\0\0'*64,22050))
            render.assert_called_once()

    def test_gpu_interruption_continues_without_repeating(self):
        def gpu(text,voice):
            yield b'first'
            raise requests.ConnectionError()
        with patch.object(engine,'gpu_stream',side_effect=gpu),patch.object(engine,'cpu_stream',return_value=[b'second']) as cpu:
            parts=list(engine.speech_stream(1,'What a surprise! What happened next?',{'voice':'gpt1'},True))
            self.assertEqual(parts,[('gpu',b'first'),('cpu',b'second')])
            self.assertEqual(cpu.call_args.args[1],'What happened next?')

    def test_gpu_request_contains_only_text_and_preset(self):
        from unittest.mock import MagicMock
        fixture=engine.wave_bytes(b'\0\0'*80,22050)
        response=MagicMock()
        response.__enter__.return_value.iter_lines.return_value=[base64.b64encode(fixture)]
        with patch.dict(os.environ,ECHO_GPU_URL='https://example--echo.modal.run',ECHO_GPU_TOKEN='x'*32), \
                patch.object(requests,'post',return_value=response) as post:
            self.assertTrue(engine.gpu_enabled())
            self.assertEqual(list(engine.gpu_stream('Hello there!','gpt1')),[fixture])
            self.assertEqual(post.call_args.kwargs['json'],{'text':'Hello there!','voice':'gpt1'})
            self.assertFalse(post.call_args.kwargs['allow_redirects'])

    def test_fc_endpoint_and_voice_isolation(self):
        from unittest.mock import MagicMock
        fixture=engine.wave_bytes(b'\0\0'*32,22050)
        response=MagicMock()
        response.__enter__.return_value.iter_lines.return_value=[base64.b64encode(fixture)]*2
        with patch.dict(os.environ,ECHO_GPU_URL='https://echo-abc.ap-southeast-1.fcapp.run/',ECHO_GPU_TOKEN='x'*40), \
                patch.object(requests,'post',return_value=response) as post:
            self.assertEqual(engine.gpu_provider(),'阿里云')
            self.assertEqual(list(engine.gpu_stream('Good morning! How are you?','gpt2')),[fixture]*2)
            self.assertEqual(post.call_args.kwargs['headers'],{'X-Echo-Auth':'x'*40})
            self.assertEqual(post.call_args.kwargs['json']['voice'],'gpt2')
            os.environ['ECHO_GPU_URL']='https://bad.example.com/'
            self.assertFalse(engine.gpu_enabled())
            with self.assertRaises(ValueError):list(engine.gpu_stream('test','gpt1'))
            post.assert_called_once()

    def test_save_both_voices(self):
        with patch.object(engine,'voice_sample',return_value=Path('fixture.npy')):
            for voice in ('gpt1','gpt2'):
                r=self.session.post(self.url+'/save',json={'id':1,'voice':voice},timeout=5)
                self.assertEqual(r.status_code,200)
                self.assertEqual(r.json()['chats'][0]['voice'],voice)


if __name__=='__main__':
    unittest.main()
