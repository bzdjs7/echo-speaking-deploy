"""Log credential-free connectivity diagnostics for the configured gateway."""
import json
import socket
import time

import requests
import public_engine as engine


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
    headers = {'Authorization': 'Bearer ' + engine.gateway_key()}
    for model in ('gpt-5.4-mini', 'gpt-4.1-mini'):
        result = {'event': 'gateway_text_check', 'model': model}
        start = time.monotonic()
        try:
            response = requests.post('https://' + host + '/v1/chat/completions',
                headers=headers, json={'model': model,
                    'messages': [{'role': 'user', 'content': 'Return JSON with en set to hello.'}],
                    'max_completion_tokens': 80, 'response_format': {'type': 'json_object'}},
                timeout=(7, 20), allow_redirects=False)
            result['status'] = response.status_code
            if response.ok:
                result['has_choices'] = bool(response.json().get('choices'))
            response.close()
        except (requests.RequestException, ValueError) as error:
            result['error'] = type(error).__name__
        result['seconds'] = round(time.monotonic() - start, 1)
        print(json.dumps(result), flush=True)
