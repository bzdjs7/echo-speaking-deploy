"""Store the optional official API key with per-user Windows DPAPI."""
import ctypes as ct
from ctypes import wintypes as wt

class Blob(ct.Structure):
    _fields_=[('size',wt.DWORD),('data',ct.c_void_p)]

def protect(data, decrypt=False):
    src=ct.create_string_buffer(data)
    raw=Blob(len(data),ct.cast(src,ct.c_void_p))
    out=Blob()
    op=ct.windll.crypt32.CryptUnprotectData if decrypt else ct.windll.crypt32.CryptProtectData
    if not op(ct.byref(raw),None,None,None,None,1,ct.byref(out)):
        raise ct.WinError()
    try:
        return ct.string_at(out.data,out.size)
    finally:
        ct.windll.kernel32.LocalFree(ct.c_void_p(out.data))

def save(directory,value,filename='openai.dpapi'):
    directory.mkdir(parents=True,exist_ok=True)
    path=directory/filename
    if value:
        tmp=path.with_suffix('.tmp')
        tmp.write_bytes(protect(value.encode()))
        tmp.replace(path)
    else:
        path.unlink(missing_ok=True)

def read(directory,filename='openai.dpapi'):
    try:
        return protect((directory/filename).read_bytes(),True).decode()
    except (OSError,UnicodeError):
        return ''

