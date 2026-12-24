"""Exercise FC without credentials, GPU resources, reference files or speech generation."""
import base64
import os
import unittest
from unittest.mock import patch,Mock

try:
    from fastapi.testclient import TestClient
    import aliyun_worker as fc
except ModuleNotFoundError as exc:
    if exc.name not in ('fastapi','httpx'):raise
    raise unittest.SkipTest('Install FastAPI and httpx for worker tests')


class WorkerTests(unittest.TestCase):
    def setUp(self):
        self.client=TestClient(fc.app)
        self.addCleanup(self.client.close)
        self.model=Mock()
        self.model.speak.return_value=iter([b'one',b'two'])
        self.headers={'X-Echo-Auth':'x'*40}
        self.env=patch.dict(os.environ,ECHO_GPU_TOKEN='x'*40)
        self.env.start()
        self.addCleanup(self.env.stop)
        self.loader=patch.object(fc,'load_model',return_value=self.model)
        self.load=self.loader.start()
        self.addCleanup(self.loader.stop)

    def test_health_does_not_request_inference(self):
        self.assertEqual(self.client.get('/healthz').status_code,200)
        self.assertEqual(self.client.post('/ready').status_code,403)
        self.load.assert_not_called()
        self.assertTrue(self.client.post('/ready',headers=self.headers).json()['ready'])
        self.model.speak.assert_not_called()

    def test_request_contract(self):
        self.assertEqual(self.client.post('/',json={}).status_code,403)
        for data in ({'voice':'other','text':'hey'},{'voice':'gpt2','text':''},
                     {'voice':'gpt1','text':'hi','history':[]},{'voice':'gpt2','text':'a'*651}):
            self.assertEqual(self.client.post('/',headers=self.headers,json=data).status_code,400)
        self.load.assert_not_called()

    def test_stream_both_presets(self):
        for voice in ['gpt1','gpt2']:
            self.model.speak.return_value=iter([b'one',b'two'])
            result=self.client.post('/',headers=self.headers,json={'voice':voice,'text':'fixture'})
            self.assertEqual([base64.b64decode(s) for s in result.content.splitlines()],[b'one',b'two'])
            self.model.speak.assert_called_with('fixture',voice)
            self.assertFalse(fc._busy.locked())
