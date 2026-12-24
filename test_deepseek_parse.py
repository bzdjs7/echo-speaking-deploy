import ast
import json
import re
from pathlib import Path

source = Path(__file__).with_name('public_engine.py').read_text(encoding='utf-8')
tree = ast.parse(source)
function = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == 'parse_chat_reply')
scope = {'json': json, 're': re}
exec(compile(ast.Module(body=[function], type_ignores=[]), 'public_engine.py', 'exec'), scope)
parse = scope['parse_chat_reply']

assert parse('{"en":"Good to hear!","zh":"很高兴听你这么说。"}', 'deepseek')['en'] == 'Good to hear!'
assert parse('```json\n{"en":"Nice!"}\n```', 'deepseek')['en'] == 'Nice!'
assert parse('That sounds relaxing. What did you watch?', 'deepseek')['en'] == 'That sounds relaxing. What did you watch?'
try:
    parse('not JSON', 'openai')
except ValueError:
    pass
else:
    raise AssertionError('invalid OpenAI response should remain an error')

print('PASS DeepSeek JSON, fenced JSON, and plain-text response parsing')
