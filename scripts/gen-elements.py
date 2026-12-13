# Vygeneruje data prvků Petra ze zdrojáků Petra 2.50 (https://github.com/Panda381/Peter, Unlicense):
#   src/data/peter-elements.json  názvy, pravidla přetahování, strom Základních prvků, výchozí hodnoty
#   src/data/peter-palette.json   paleta Petra
#   public/peter-icons.png        atlas ikon všech prvků (32×32, 32 ve sloupci)
# Použití: python3 scripts/gen-elements.py <cesta k Peter250src> [src/data] [public]
# Vyžaduje Pillow (pip install pillow).
import re, json, sys, os
from PIL import Image
src = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else 'src/data'
pub = sys.argv[3] if len(sys.argv) > 3 else 'public'
rd = lambda p: open(os.path.join(src, p), 'rb').read().decode('cp1250')
ids = {m[0]: int(m[1]) for m in re.findall(r'#define\s+(IDF_\w+)\s+(\d+)', rd('resource.h'))}
names = {}
for m in re.finditer(r'^(IDF_\w+),\s*"((?:[^"\\]|\\.)*)"', rd('TextCz.inc'), re.M):
    names[m[1]] = m[2].replace('\\"', '"')
init = '\n'.join(l for l in rd('ProgInit.inc').split('\n') if not l.lstrip().startswith('//'))
init = re.sub(r'/\*.*?\*/', '', init, flags=re.S)
fpart = init[init.index('InitTabFunc[]'):init.index('InitTabStr[]')]
PR = dict(PR_COMMAND=1,PR_EXPRES=2,PR_TEXT=4,PR_BOOL=8,PR_ICON=16,PR_MAP=32,PR_PIC=64,PR_SPRITE=128,PR_SOUND=256,PR_MUSIC=512,PR_DIGIT=1024)
PRALL = 2|4|8|16|32|64|128|256|512
PRP = dict(PR_EXP=1,PR_LOCK=2,PR_LOCK_DEP=4,PR_OFF=8,PR_OFF_DEP=16,PR_ONE=32,PR_INTERN=64,PR_NOMOVE=128,PR_NEW=256,PR_SETPAR=512,PR_PARPAR=1024,PR_CD=2048,PR_ALTEXT=4096,PR_CD2=8192,PR_NOREFER=16384,PR_LITE=0)
def ev(expr, tab):
    v = 0
    for t in expr.split('|'):
        t = t.strip()
        if t in ('0', ''): continue
        if t == 'PR_ALLDATA': v |= PRALL; continue
        if t == 'PR_ALL': v |= PRALL | 1; continue
        if t not in tab: raise Exception('unknown ' + t)
        v |= tab[t]
    return v
funcs = {}
rid = {v: k for k, v in ids.items()}
bad = 0
for i, m in enumerate(re.finditer(r'^\s*([^\n/]*?),\s*([^\n/]*?),\s*([^\n/]*?),\s*"([^"]*)",\s*//\s*(IDF_\w+)', fpart, re.M)):
    fid = 20000 + i; n = rid.get(fid, m[5])
    if n != m[5]: bad += 1; print(fid, n, m[5])
    funcs[fid] = dict(id=fid, key=n[4:], name=names.get(n, n), src=ev(m[1], PR), dst=ev(m[2], PR), par=ev(m[3], PRP), imp=m[4])
print('comment mismatches', bad)
print('funcs', len(funcs), 'ids', len(ids))
def tree(part):
    res = []
    for m in re.finditer(r'(NOREFER\s*\|)?\s*(\d+),\s*(IDF_\w+)', re.sub(r'//[^\n]*', '', part)):
        res.append([int(m[2]), ids[m[3]], 1 if m[1] else 0])
    return res
spart = init[init.index('InitTabStr[]'):init.index('InitTabCls[]')]
cpart = init[init.index('InitTabCls[]'):]
struct = tree(spart); cls = tree(cpart)
print('struct', len(struct), 'cls', len(cls))
# výchozí hodnoty parametrů z kompilátoru zavaděče (Loader/Comp*.cpp)
defaults = {}
consts = {'DEFCOLOR': 0xFFFFFF, 'TRUE': True, 'FALSE': False, 'true': True, 'false': False}
for fn in sorted(os.listdir(os.path.join(src, 'Loader'))):
    if not (fn.lower().startswith('comp') and fn.lower().endswith('.cpp')): continue
    text = open(os.path.join(src, 'Loader', fn), 'rb').read().decode('cp1250')
    cur = []
    for line in text.split('\n'):
        m = re.match(r'\s*case\s+(IDF_\w+)\s*:', line)
        if m:
            if not cur or cur[-1][1]: cur = []
            cur.append([m[1][4:], False]); continue
        if re.match(r'\s*(return|break)\b', line): cur = []; continue
        m = re.search(r'Comp\w*SubPar\w*\(\s*index\s*,\s*(IDF_\w+)\s*,\s*([^)]+?)\s*\)', line)
        if m and cur:
            v = m[2].strip()
            try: val = consts[v] if v in consts else (int(v, 16) if v.lower().startswith(('0x','-0x')) else float(v))
            except ValueError: continue
            for c in cur:
                c[1] = True
                defaults.setdefault(c[0], {})[m[1][4:]] = val
print('defaults', len(defaults))
json.dump(dict(funcs=list(funcs.values()), struct=struct, cls=cls, defaults=defaults), open(os.path.join(out, 'peter-elements.json'), 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
# icon atlas
N = max(ids.values()) - 20000 + 1
cols = 32; rows = (N + cols - 1) // cols
atlas = Image.new('RGBA', (cols*32, rows*32), (0,0,0,0))
pal = None
for i in range(N):
    p = os.path.join(src, 'HLP/IDF/IDF%d.BMP' % (20000+i))
    if not os.path.exists(p): continue
    im = Image.open(p)
    if pal is None: pal = im.getpalette()[:768]
    px = im.load(); rgba = im.convert('RGBA'); rp = rgba.load()
    for y in range(32):
        for x in range(32):
            if px[x, y] == 0: rp[x, y] = (0,0,0,0)
            elif px[x, y] == 1: rp[x, y] = (0,0,0,90)
    atlas.paste(rgba, ((i % cols)*32, (i//cols)*32))
atlas.save(os.path.join(pub, 'peter-icons.png'), optimize=True)
json.dump([pal[i*3:i*3+3] for i in range(256)], open(os.path.join(out, 'peter-palette.json'), 'w'))
