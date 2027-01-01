import ast
import re
import subprocess
from files import ROOT, CONFIG, checked, gather, included, link, require

def content(p):
    return checked(ROOT,p).read_bytes().decode('utf8')

def locate(item, cache):
    file,symbol,test,topic=[item[k] for k in ('file','symbol','test','topic')]
    checked(ROOT,test)
    if file not in cache:
        index = {}
        for node in ast.parse(content(file)).body:
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                index[node.name] = None if node.name in index else node.lineno
        cache[file] = index
    line = cache[file].get(symbol)
    require(line is not None,'ambiguous or absent: '+symbol)
    related=item.get('related',[])
    for p in related:
        checked(ROOT,p)
    return f'- {topic} → {file}:{line} #{symbol} → {test}'+(' → '+', '.join(related) if related else '')

def budget(text,lines,size):
    return len(text.rstrip().splitlines())<=lines and len(text.encode())<=size

def sync(check=True):
    cache = {}
    rows = [locate(item, cache) for item in CONFIG['map']]
    require(rows,'empty map')
    pages={'docs/MAP.md':rows}
    if not budget('\n'.join(rows),150,12000) or (ROOT/'docs/ai/modules/part-1.md').exists():
        pages['docs/MAP.md']=[]
        for i in range(0,len(rows),35):
            p=f'docs/ai/modules/part-{1+i//35}.md'
            pages[p]=rows[i:i+35]
            pages['docs/MAP.md'].append('- '+CONFIG['map'][i]['topic']+' … '+CONFIG['map'][min(i+34,len(rows)-1)]['topic']+' → '+p)
    start,end='<!-- lifecycle:map -->','<!-- /lifecycle:map -->'
    # Keep files and hand-written notes when the generated map shrinks.
    active = len(pages)
    folder = ROOT/'docs/ai/modules'
    if active > 1:
        for parent in (ROOT/'docs', ROOT/'docs/ai', folder):
            require(not parent.exists() or not link(parent), 'linked docs')
        if folder.exists():
            for f in folder.iterdir():
                if not re.fullmatch(r'part-[1-9][0-9]*\.md', f.name):
                    continue
                p = f.relative_to(ROOT).as_posix()
                if p not in pages and start in content(p):
                    pages[p] = []
    for p,ls in pages.items():
        f=ROOT/p
        d=f.parent
        while d!=ROOT:
            require(not d.exists() or not link(d),'linked docs')
            d=d.parent
        old=content(p) if f.exists() else None
        text=old if old is not None else '# '+('项目导航' if p=='docs/MAP.md' else '模块索引')+'\n\n'+start+'\n'+end+'\n'
        require(text.count(start)==text.count(end)==1 and text.index(start)<text.index(end),'unmanaged map')
        new=text.split(start)[0]+start+'\n'+'\n'.join(ls)+'\n'+end+text.split(end)[1]
        require(budget(new,180,14336),'map budget: '+p)
        if new!=old:
            require(not check,'stale map: '+p)
            f.parent.mkdir(parents=True,exist_ok=True)
            with f.open('xb' if old is None else 'wb') as stream:
                stream.write(new.encode())
    return dict(pages=active,entries=len(rows))

def refs(term):
    require(len(term)>=2,'expected symbol')
    found=[f'{p}:{i}' for p in gather() if p.endswith('.py') and not p.startswith('scripts/') for i,line in enumerate(content(p).splitlines(),1) if term in line]
    return dict(textMatches=found[:60],count=len(found),dynamic='unconfirmed')

def guard():
    from impact import validate_paths
    files=gather()
    validate_paths(files)
    a,c,r=map(content,['AGENTS.md','docs/CONTRACTS.md','README.md'])
    require(budget(a,80,3072) and all(len(s)<=280 for s in a.splitlines()),'entry budget')
    for marker in CONFIG['anchors']:
        require(marker in a,'missing anchor: '+marker)
    for text,folder in [(a,''),(c,'docs/')]:
        require('README.md' in text and not re.search(r'(?:node|python3?|npm|pnpm|yarn|pytest)\s+(?:run\s+)?(?:scripts/|test|check|verify|bench)',text,re.I),'command routing')
        for href in re.findall(r'\]\(([^#)\s]+)',text):
            # Only docs/ can step up once. Keep all other components subject to checked().
            checked(ROOT,href[3:] if folder and href.startswith('../') else folder+href.removeprefix('./'))
    require('离线验收' in r and 'scripts/lifecycle.py check' in r,'missing check')
    require(set(CONFIG['exclude']).issubset(content('.gitignore').splitlines()),'ignore coverage')
    warnings=[]
    for p in files:
        if p.startswith(('src/','lib/','app/')) and p.endswith('.py'):
            ls=content(p).rstrip().splitlines()
            if len(ls)>600 or any(len(s)>400 for s in ls):
                warnings.append(p)
    return {**sync(),'warnings':warnings}

def git():
    r=subprocess.run(['git','--no-optional-locks','ls-files','-z'],cwd=ROOT,capture_output=True)
    require(r.returncode==0,'git unavailable')
    names=set(filter(bool,r.stdout.decode().split('\0')))
    require(all(included(p) for p in names) and set(gather()).issubset(names),'index mismatch')
    return dict(tracked=len(names))
