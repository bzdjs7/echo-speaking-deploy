"""Log credential-free connectivity diagnostics for the configured gateway."""
import json
import socket
import time

import requests


def check():
    host = 'api.aixhub.vip'
    result = {'event': 'gateway_connectivity'}
    start = time.monotonic()
    try:
        result['addresses'] = sorted({entry[4][0] for entry in socket.getaddrinfo(host, 443)})
        response = requests.get('https://' + host + '/v1/models', timeout=(7, 10), allow_redirects=False)
        result['status'] = response.status_code
        response.close()
    except requests.RequestException as error:
        result['error'] = type(error).__name__
    except OSError as error:
        result['error'] = type(error).__name__
    result['seconds'] = round(time.monotonic() - start, 1)
    print(json.dumps(result), flush=True)
