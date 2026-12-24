"""Exercise public voice selection with silent fixture bytes and mocked inference."""
import importlib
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

    def test_save_both_voices(self):
        with patch.object(engine,'voice_sample',return_value=Path('fixture.npy')):
            for voice in ('gpt1','gpt2'):
                r=self.session.post(self.url+'/save',json={'id':1,'voice':voice},timeout=5)
                self.assertEqual(r.status_code,200)
                self.assertEqual(r.json()['chats'][0]['voice'],voice)


if __name__=='__main__':
    unittest.main()
