import sys, hashlib

src = open(sys.argv[1], 'rb').read()
import json
asar = sys.argv[2]
data = open(asar, 'rb').read()
hs = int.from_bytes(data[12:16], 'little')
base = 16 + hs
header = json.loads(data[16:base].decode('utf-8'))


def find(node, name, path=''):
    for n, meta in node.get('files', {}).items():
        p = path + '/' + n if path else n
        if 'files' in meta:
            r = find(meta, name, p)
            if r: return r
        elif n == name:
            off = int(meta.get('offset', 0)); size = int(meta.get('size', 0))
            return data[base + off: base + off + size]
    return None


emb = find(header, sys.argv[3])
print('src bytes=%d  embedded bytes=%d' % (len(src), len(emb)))
print('src md5  =', hashlib.md5(src).hexdigest())
print('emb md5  =', hashlib.md5(emb).hexdigest())

a = src.replace(b'\r\n', b'\n')
b = emb.replace(b'\r\n', b'\n')
print('after CRLF->LF equal:', a == b)
if a != b:
    la = a.decode('utf-8', 'replace').split('\n')
    lb = b.decode('utf-8', 'replace').split('\n')
    print('lines src=%d emb=%d' % (len(la), len(lb)))
    import difflib
    n = 0
    for line in difflib.unified_diff(la, lb, 'src', 'emb', lineterm='', n=1):
        print(line[:200]); n += 1
        if n > 60: break
