"""Package vosk-browser's embedded worker separately for a strict page CSP."""
import base64
import re
import sys
import tarfile
from pathlib import Path

with tarfile.open(sys.argv[1]) as archive:
    source=archive.extractfile('package/dist/vosk.js').read().decode()
match=re.search(r"var WorkerFactory = createBase64WorkerFactory\('([a-zA-Z0-9+/=]+)'[^;]*;", source)
if not match:raise ValueError('Unexpected worker bundle')
worker=base64.b64decode(match[1],validate=True)
replacement="var WorkerFactory = function(){return new Worker('/vosk-worker-0.0.8.js')};"
client=source[:match.start()]+replacement+source[match.end():]
notice=b'/* Echo: vosk-browser 0.0.8, worker split for same-origin loading. Apache-2.0. */\n'
Path('models/vosk-worker-0.0.8.js').write_bytes(notice+worker)
Path('models/vosk-0.0.8.js').write_bytes(notice+client.encode())
