"""File policy shared by the generated Python commands."""
from pathlib import Path
import hashlib
import json
import os
import re
import uuid

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = Path(os.path.abspath(ROOT / (os.getenv('PROJECT_ARCHIVE_ROOT') or '../_archives/' + ROOT.name)))
def read(f):
    return json.loads(f.read_text(encoding='utf8'))
CONFIG = read(ROOT / 'scripts/manifest.json')

def require(ok, reason):
    if not ok:
        raise ValueError(reason)

def digest(data):
    return hashlib.sha256(data if isinstance(data, bytes) else data.encode()).hexdigest()

def unique():
    return str(uuid.uuid4())

def link(f):
    return f.is_symlink() or bool(getattr(f.lstat(), 'st_file_attributes', 0) & 1024)

def outside(location):
    loc = Path(os.path.abspath(location))
    for f in (loc, *loc.parents):
        if f.exists():
            require(not link(f), 'linked destination')
            require(not f.resolve().is_relative_to(ROOT), 'destination inside project')
    return loc

def write(f, data):
    outside(f)
    f.parent.mkdir(parents=True, exist_ok=True)
    with f.open('xb') as out:
        out.write(data if isinstance(data, bytes) else data.encode())

def save(f, obj):
    write(f, json.dumps(obj, ensure_ascii=False, indent=2)+'\n')

def rel(p):
    for seg in p.split('/'):
        require(seg and not re.search(r'[. ]$|[:\\\x00-\x1f]|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)',seg,re.I),'invalid relative path')
    return p

SENSITIVE = re.compile(r'^(\.env($|\.)|\.git$|\.ssh$|\.npmrc$|_archives$|node_modules$|__pycache__$|\.venv$|logs?$|coverage$|runtime$|backups?$|credentials?(\.|$)|secrets?(\.|$)|(?:sessions?|cookies?|accounts?)\.json|id_(rsa|ed25519)$)|\.(key|pem|pfx|db|sqlite3?|log|bak|pyc)$', re.I)

def excluded(p):
    for s in rel(p).lower().split('/'):
        if SENSITIVE.search(s):
            return True
        for k in CONFIG['exclude']:
            k=k.lower()
            if (s.endswith(k[1:]) if k.startswith('*') else s.startswith(k[:-1]) if k.endswith('*') else k==s):
                return True
    return False

def included(p,kind='source'):
    require(kind in ('source','release'),'unknown scope')
    if kind=='release' and p in CONFIG.get('sourceOnly',[]):
        return False
    return not excluded(p) and any(p==r or p.startswith(r+'/') for r in CONFIG[kind])

def checked(base,p):
    f=base
    for seg in rel(p).split('/'):
        f=f/seg
        require(not link(f),'link in input')
    require(f.is_file() and f.stat().st_nlink==1,'not a plain file')
    return f

PATTERN=re.compile(r"""-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|\bsk-|AKIA)[A-Za-z0-9_-]{12,}|(?:authorization\s*:\s*bearer\s+|(?:password|token|api[_-]?key|secret)["']?\s*[:=]\s*["']?)[\w./+=-]{8,}|(?:\b[a-z]:[\\/]|/(?:Users|home)/)[^\s'"<>]+""",re.I|re.ASCII)
FIELD=re.compile(r"""(?:password|passwd|access[_-]?token|token|api[_-]?key|secret|cookie|session(?:id)?|authorization|private[_-]?key)["']?\s*[:=]\s*["']?[^\s"',}\]]+""",re.I)
def inspect_json(v,p):
    if isinstance(v,str):
        scan_text(v,p)
    elif isinstance(v,list):
        for item in v:
            inspect_json(item,p)
    elif isinstance(v,dict):
        for key,value in v.items():
            k=re.sub('[^a-z0-9]','',key,flags=re.I)
            sensitive=re.search(r'(?:passw(?:or)?d|token|secret|cookie|authorization|session(?:id)?|apiKey|privateKey)s?$',k,re.I)
            require(not sensitive or value is None or value=='','sensitive JSON: '+p)
            inspect_json(value,p)

def scan(data,p):
    try:
        s=data.decode('utf-8-sig')
    except UnicodeError:
        raise ValueError('review binary or encoding: '+p)
    if p.lower().endswith('.json'):
        inspect_json(json.loads(s),p)
    scan_text(s,p)

def scan_text(s,p):
    require('\0' not in s and not PATTERN.search(s) and not FIELD.search(s),'sensitive content or local path: '+p)
    for authority in re.findall(r"""https?://([^/\s?#"'<>]+)""",s,re.I):
        require(re.fullmatch(r'[a-z0-9.-]+(?::\d{1,5})?',authority,re.I),'ambiguous URL: '+p)
        domain=authority.split(':')[0]
        require(domain.lower() in ['localhost','127.0.0.1','example.com','example.org','example.net',*CONFIG.get('domains',[])],'unlisted domain: '+p)

def review_file(p,kind):
    release=kind=='release'
    require(included(p) or release and included(p,'release'),'unlisted file: '+p)
    if re.search(r'\.(?:[cm]?[jt]sx?|py)$',p,re.I):
        return
    if not included(p,'release') and re.fullmatch(r'docs/ai/modules/part-[1-9]\d*\.md|AGENTS\.md|README\.md|docs/(?:MAP|HISTORY|CONTRACTS)\.md',p):
        return
    source_only=CONFIG.get('sourceOnly',[])
    require(isinstance(source_only,list),'expected sourceOnly paths')
    shared=p in CONFIG.get('runtimeRequired',[])
    if not release:
        require(shared or p in source_only or p in CONFIG['source'] or p in CONFIG['required']
                or p=='scripts/lifecycle.lock.json','review source resource: '+p)
    elif included(p,kind):
        require(shared or p in CONFIG['release'] or p in CONFIG['releaseRequired'],'review release resource: '+p)
    else:
        require(p in source_only or p in ('scripts/manifest.json','scripts/lifecycle.lock.json',
                '.github/workflows/ci.yml','.gitignore','tsconfig.json','pnpm-lock.yaml','yarn.lock','uv.lock'),
                'review release resource: '+p)

def gather(base=ROOT,kind='source',strict=False,exporting=False):
    result={}
    def walk(folder):
        for f in folder.iterdir():
            p=f.relative_to(base).as_posix()
            if excluded(p):
                require(not strict,'extra excluded entry')
                continue
            require(not link(f),'link in input')
            if f.is_dir():
                walk(f)
                continue
            if exporting:
                review_file(p,kind)
            if not included(p,kind):
                require(not strict and (kind=='release' or not re.search(r'\.([cm]?[jt]sx?|py|html?|css)$',p,re.I)),'unlisted file: '+p)
            else:
                require(p!='__proto__','invalid entry')
                data=checked(base,p).read_bytes()
                scan(data,p)
                result[p]=digest(data)
    walk(base)
    for p in CONFIG['releaseRequired' if kind=='release' else 'required']:
        require(p in result,'missing required: '+p)
    for p in CONFIG.get('runtimeRequired',[]):
        require(p in result,'missing runtime resource: '+p)
    require(result,'empty inventory')
    return result

def fingerprint(files):
    return digest(''.join((files[p] or 'null')+'  '+p+'\n' for p in sorted(files)))

def verify_snapshot(folder,files):
    outside(folder)
    require(files,'empty snapshot')
    def walk(d):
        count=0
        for f in d.iterdir():
            require(not link(f),'snapshot link')
            if f.is_dir():
                count+=walk(f)
                continue
            p=f.relative_to(folder).as_posix()
            require(digest(checked(folder,p).read_bytes())==files.get(p),'snapshot mismatch: '+p)
            count+=1
        return count
    require(walk(folder)==len(files),'snapshot incomplete')

def snapshot(target,files,base=ROOT):
    outside(target)
    require(files,'empty snapshot')
    target.mkdir(parents=True)
    for p,expected in files.items():
        require(included(p) or included(p,'release'),'invalid copy path')
        data=checked(base,p).read_bytes()
        require(digest(data)==expected,'source changed: '+p)
        scan(data,p)
        write(target/p,data)
    verify_snapshot(target,files)

def export_tree(dest,kind='source'):
    files=gather(ROOT,kind,exporting=True)
    snapshot(Path(dest).absolute(),files)
    require(gather(ROOT,kind,exporting=True)==files,'source changed')
    return dict(count=len(files),scope=kind,verified=False,digest=fingerprint(files))

def redact(s):
    return '\n'.join('[redacted]' if FIELD.search(line) or PATTERN.search(line) or re.search(r'secret|password|token|cookie|authorization|api.key|bearer|private.key',line,re.I) else line for line in s.splitlines())
