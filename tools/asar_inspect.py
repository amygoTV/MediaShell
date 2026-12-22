import os, json, hashlib, sys

asar = sys.argv[1] if len(sys.argv) > 1 else r'D:\MediaShell\resources\app.asar'
with open(asar, 'rb') as f:
    data = f.read()

# asar header: 4 bytes pickle size, then 4 bytes header size, then 4 bytes of ...,
# header_size = struct.unpack('<I', data[12:16])[0]; base = 16 + header_size
hs = int.from_bytes(data[12:16], 'little')
base = 16 + hs
header = json.loads(data[16:base].decode('utf-8'))

files = header.get('files', {})


def walk(node, path=''):
    for name, meta in node.get('files', {}).items():
        p = path + '/' + name if path else name
        if 'files' in meta:
            walk(meta, p)
        else:
            yield p, meta


targets = ['index.html', 'app.js', 'main.js', 'style.css']
for p, meta in walk(header):
    if p in targets:
        off = int(meta.get('offset', 0))
        size = int(meta.get('size', 0))
        blob = data[base + off: base + off + size]
        md5 = hashlib.md5(blob).hexdigest()
        print('%-14s size=%-9d md5=%s' % (p, size, md5))
        if p == 'index.html':
            txt = blob.decode('utf-8', 'replace')
            for key in ['btnSkipCfg', 'btnFullscreen', 'btnPiP', 'btnPrevEp', 'btnNextEp', 'skipCfgDialog']:
                print('     %-16s %s' % (key, key in txt))
        if p == 'app.js':
            txt = blob.decode('utf-8', 'replace')
            for key in ['resolveCatTids', 'openSkipCfg', 'fetchCategoryFromOtherSites', 'parentNameHint']:
                print('     %-26s %s' % (key, key in txt))
        if p == 'main.js':
            txt = blob.decode('utf-8', 'replace')
            for key in ['EXE_DIR', 'MSHELL_DATA', 'PORTABLE_EXECUTABLE_DIR']:
                print('     %-26s %s' % (key, key in txt))
