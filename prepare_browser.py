"""Export only generic speaker-independent assets for on-device acceleration."""
from pathlib import Path
import json
import sys
import tarfile
import onnx
from onnx import helper,TensorProto


def split(source,out):
    model=onnx.load(source)
    g=model.graph
    start=next(i for i,n in enumerate(g.node) if n.name=='/dec/conv_pre/Conv')
    cut=g.node[start].input[0]
    assert cut=='/Mul_output_0' and g.node[start-1].name=='/ConstantOfShape_1'
    latent=helper.make_tensor_value_info(cut,TensorProto.FLOAT,[1,192,'time'])
    # The original decoder takes the shape of tgt_g solely to make zeros.
    # Supply a literal instead. Only the server graph has a target input.
    zero=helper.make_tensor(g.node[start-1].output[0],TensorProto.FLOAT,[1,256,1],[0.]*256)
    def save(nodes,inputs,outputs,filename,extra=()):
        used={x for n in nodes for x in n.input}
        weights=[x for x in g.initializer if x.name in used]+list(extra)
        graph=helper.make_graph(nodes,filename,inputs,outputs,weights)
        part=helper.make_model(graph,opset_imports=model.opset_import,ir_version=model.ir_version)
        onnx.checker.check_model(part)
        onnx.save(part,out/filename)
    save(g.node[:start-2],g.input,[latent],'private-flow.onnx')
    save(g.node[start:],[latent],g.output,'decoder-v1.onnx',[zero])


def package(folder,lex,archive,out):
    with tarfile.open(archive) as files:
        for name in ['ort.wasm.min.mjs','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm']:
            (out/name).write_bytes(files.extractfile('package/dist/'+name).read())
    vocab={s:int(n) for s,n in (line.rsplit(' ',1) for line in (folder/'tokens.txt').read_text('utf8').splitlines())}
    entries={}
    for line in lex.read_text('utf8').splitlines():
        word,sep,phones=line.partition(' || ')
        if not sep or ' ' in word:continue
        tokens=[vocab[x] for x in phones if x in vocab and x!=' ']
        if tokens:entries.setdefault(word.lower(),tokens)
    (out/'us-v1.json').write_text(json.dumps(entries,separators=(',',':')),'utf8')
    (out/'af-v1.bin').write_bytes((folder/'voices.bin').read_bytes()[:511*256*4])


if __name__=='__main__':
    folder,lex,archive,converter=map(Path,sys.argv[1:])
    out=Path('models')
    package(folder,lex,archive,out)
    split(converter,out)
    print('Browser models ready')
