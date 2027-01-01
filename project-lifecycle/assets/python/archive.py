"""Immutable project objects, verified history and explicit retention plans."""
import os
import re
import json
from pathlib import Path
from files import (ROOT, ARCHIVE, CONFIG, outside, checked, rel, digest, scan, require,
                   save, write, unique, fingerprint, verify_snapshot,link)

OWNER=digest(str(ROOT))
HOME=ARCHIVE/'v2'/OWNER[:20]
ACTIVE=None

def uid(s):
    return isinstance(s,str) and re.fullmatch('[a-f0-9-]{36}',s)

def names(d):
    return sorted(f.name for f in d.iterdir()) if outside(d).exists() else []

def raw(d,p):
    return checked(outside(d),p).read_bytes()

def data(d,p):
    return json.loads(raw(d,p))

def obj(sha):
    require(isinstance(sha,str) and re.fullmatch('[a-f0-9]{64}',sha),'bad object id')
    return HOME/'objects'/sha[:2]/sha

def content(sha):
    b=raw(obj(sha).parent,sha)
    require(digest(b)==sha,'object mismatch: '+sha)
    return b

def capture(files):
    require(files,'empty snapshot')
    for p,sha in files.items():
        b=checked(ROOT,p).read_bytes()
        scan(b,p)
        require(digest(b)==sha,'source changed')
        if not outside(obj(sha)).exists():
            write(obj(sha),b)
        content(sha)
    return fingerprint(files)

def validate_objects(m):
    require(m['files'] and fingerprint(m['files'])==m['digest'],'damaged snapshot')
    for p,sha in m['files'].items():
        rel(p)
        if not m.get('partial') or sha is not None:
            content(sha)

def journal():
    folder=HOME/'journal'
    rows=[n for n in names(folder) if folder/n!=ACTIVE]
    for i,n in enumerate(rows,1):
        require(re.fullmatch(r'\d{12}\.(ok|[a-f0-9-]{36}\.[a-f0-9]{64})',n) and int(n[:12])==i,'busy or interrupted transaction: '+n)
    return rows

def transaction(fn):
    global ACTIVE
    if not outside(HOME/'project.json').exists():
        save(HOME/'project.json',dict(project=OWNER))
    require(data(HOME,'project.json')['project']==OWNER,'archive owner mismatch')
    folder=HOME/'journal'
    prefix=f'{len(journal())+1:012d}.'
    lock=folder/(prefix+'lock')
    save(lock,dict(pid=os.getpid()))
    ACTIVE=lock
    suffix='ok'
    def stale():
        return any(n.startswith(prefix) and folder/n!=lock for n in names(folder))
    try:
        require(not stale(),'retry concurrent change')
        result=fn()
        if result.get('status') in ('pass','cancelled') and uid(result.get('id')):
            ident=result['id']
            suffix=ident+'.'+digest(raw(ARCHIVE/'batches'/ident,'final.json'))
        return result
    finally:
        ACTIVE=None
        lock.rename(HOME/('retry-'+unique()) if stale() else folder/(prefix+suffix))

def history():
    return dict(n.split('.')[1:] for n in journal() if not n.endswith('.ok'))

def latest():
    order=history()
    if order:
        ident=next(reversed(order))
        b=raw(ARCHIVE/'batches'/ident,'final.json')
        require(digest(b)==order[ident],'broken history')
        return json.loads(b).get('cycle')

def records(d):
    entries=[p for p in names(d) if p in ('full.json','batch.json','L3.json') or re.fullmatch(r'(pending-|after-|evidence-|done-).*\.json',p)]
    entries.extend('original/'+n+'/meta.json' for n in names(d/'original'))
    return {p:digest(raw(d,p)) for p in entries}

def seal(d,b,r,result):
    if b.get('format')!=2:
        return
    result['resolved']=[x for x in r.get('resolved',[]) if uid(x)]
    result.update(pin=r.get('pin') is True or r.get('release') is True,records=records(d),runs={},attachments={})
    if result['status']!='cancelled' and result['level']!='L0':
        for run in result['run'].split(','):
            result['runs'][run]=[digest(raw(ARCHIVE/'runs'/run,p)) for p in ('plan.json','result.json')]
    for name in result['records']:
        if not name.startswith('pending-review-'):
            continue
        old=data(d,name)
        sha=digest(json.dumps(old,ensure_ascii=False,separators=(',',':')))
        require(name=='pending-review-'+sha+'.json' and digest(raw(d,old['report']))==old['evidence'],'changed pending review')
        for p,sha in old['attachments'].items():
            require(digest(raw(ARCHIVE if p.startswith('runs/') else d,p))==sha,'changed pending attachment')
            result['attachments'][p]=sha
        for run,sums in old['runs'].items():
            folder=ARCHIVE/'runs'/run
            require(uid(run) and [digest(raw(folder,p)) for p in ('plan.json','result.json')]==sums,'changed pending run')
            for step in data(folder,'result.json')['steps']:
                require(digest(raw(folder,step['log']))==step['logDigest'],'changed pending log')
            result['runs'][run]=sums
    for p in r.get('attachments',[]):
        require(p.startswith(('scratch/','runs/')),'invalid evidence path')
        if p.startswith('runs/'):
            run=p.split('/')[1]
            require(uid(run) and data(ARCHIVE/'runs'/run,'plan.json')['project']==b['project'],'foreign attachment')
        result['attachments'][p]=digest(raw(ARCHIVE if p.startswith('runs/') else d,p))

def walk(d,prefix=''):
    for n in names(d):
        f=d/n
        require(not link(f),'linked archive entry')
        if f.is_dir():
            yield from walk(f,prefix+n+'/')
        else:
            require(f.is_file() and f.stat().st_nlink==1,'unsafe archive entry')
            yield prefix+n,f.stat().st_size

def inventory(d):
    return {rel(p):digest(raw(d,p)) for p,_ in walk(d)}

def scratch(d,task=None):
    if task is None:
        p=outside(d/'scratch'/unique())
        p.mkdir(parents=True)
        return dict(path=str(p))
    require(uid(task),'invalid task')
    folder=outside(d/'scratch'/task)
    require(folder.exists(),'missing task')
    files=inventory(folder)
    save(d/('done-'+task+'.json'),dict(files=files))
    return dict(count=len(files))

def restore(d,b,target,point='--before'):
    dest=outside(Path(target))
    require(not dest.exists() and not dest.is_relative_to(ARCHIVE),'new external destination required')
    require(not (d/'retired.json').exists(),'snapshot retired')
    modern=b.get('format')==2
    files,absent,legacy={},[],{}
    scope='per-file'
    if point=='--after':
        final=data(d,'final.json')
        require(final.get('tree') and final['status']=='pass','no complete final snapshot')
        if modern:
            m=data(d,final['tree'])
            require(m['digest']==final['digest'],'wrong final tree')
            validate_objects(m)
            files={p:sha for p,sha in m['files'].items() if sha is not None}
            absent.extend(p for p,sha in m['files'].items() if sha is None)
            if m.get('partial'):
                scope='partial-after'
        else:
            folder=outside(d/rel(final['tree']))
            files=inventory(folder)
            require(fingerprint(files)==final['digest'],'legacy tree mismatch')
            legacy=dict.fromkeys(files,folder)
        if scope!='partial-after':
            scope='after'
    elif (d/'full.json').exists() and point!='--original':
        m=data(d,'full.json')
        files=m['files']
        if modern:
            validate_objects(m)
        else:
            verify_snapshot(d/'before',files)
        legacy=dict.fromkeys(files,d/'before')
        scope=m['point']
    else:
        require(b['level']<'L2' or point=='--original','missing full snapshot')
        for n in names(d/'original'):
            folder=d/'original'/n
            m=data(folder,'meta.json')
            p=rel(m['file'])
            require(digest(p)==n,'wrong original')
            if m['sha'] is None:
                absent.append(p)
                continue
            files[p]=m['sha']
            legacy[p]=folder/'tree'
            if modern:
                content(m['sha'])
            else:
                verify_snapshot(legacy[p],{p:m['sha']})
    for p in files:
        rel(p)
    require(files or absent,'empty backup')
    dest.mkdir()
    for p,sha in files.items():
        write(dest/p,content(sha) if modern else raw(legacy[p],p))
    if files:
        verify_snapshot(dest,files)
    return dict(scope=scope,count=len(files),absent=absent,digest=fingerprint(files))

def batch_ids():
    folder=ARCHIVE/'batches'
    return [n for n in names(folder) if uid(n) and data(folder/n,'batch.json')['project']==OWNER]

def open_ids():
    return dict(open=[n for n in batch_ids() if not (ARCHIVE/'batches'/n/'final.json').exists()])

def check_closed(d,ident,order=None):
    if order is None:
        order=history()
    b=raw(d,'final.json')
    f=json.loads(b)
    require(digest(b)==order.get(ident) and f['id']==ident,'unsealed batch')
    if f['status']=='cancelled':
        require(f['pin'] is True,'unprotected cancellation')
    else:
        require(f['status']=='pass' and digest(raw(d,f['report']))==f['evidence'],'unsealed batch')
    require(records(d)==f['records'],'record changed')
    for run,sums in f['runs'].items():
        folder=ARCHIVE/'runs'/run
        require(uid(run) and [digest(raw(folder,p)) for p in ('plan.json','result.json')]==sums,'broken run')
        for step in data(folder,'result.json')['steps']:
            require(digest(raw(folder,step['log']))==step['logDigest'],'broken log')
    for p,sha in f['attachments'].items():
        require(digest(raw(ARCHIVE if p.startswith('runs/') else d,p))==sha,'broken attachment')
    return f


def inspect(detail=False):
    require(not outside(HOME).exists() or data(HOME,'project.json')['project']==OWNER,'archive owner mismatch')
    policy=CONFIG.get('archive',{})
    keep=policy.get('keep',10)
    require(type(keep)==int and 1<=keep<=2**53-1,'invalid keep')
    order=history()
    closed,pinned,opened,runs,blocked={},set(),[],[],set()
    protected,refs,sizes,files,temporary=set(),{},{},[],[]
    total=temp=logical=legacy=0
    last_full=None
    def add(folder,entries,ident):
        for p,sha in entries.items():
            require(ident is None or uid(ident),'invalid scratch owner')
            require(folder.parent.name!='runs' or re.match(r'scratch-\d+/',p),'unexpected scratch path')
            f=folder/rel(p)
            busy=(folder/p.split('/')[0] if folder.parent.name=='runs' else folder)/'.pl-active'
            if not busy.exists() and f.exists() and digest(raw(folder,p))==sha:
                temporary.append(dict(path=str(f),busy=str(busy),sha=sha,batch=ident,reason='finished scratch',size=f.stat().st_size))
    owned=[HOME]
    for ident in batch_ids():
        d=ARCHIVE/'batches'/ident
        owned.append(d)
        b=data(d,'batch.json')
        if 'format' not in b:
            legacy+=1
            continue
        require(b['format']==2 and b['id']==ident,'unknown archive version or owner')
        unfinished=not (d/'final.json').exists()
        if unfinished:
            opened.append(ident)
        f=dict(records=records(d),attachments={}) if unfinished else check_closed(d,ident,order)
        for p,sha in f['attachments'].items():
            src=ARCHIVE if p.startswith('runs/') else d
            require(digest(raw(src,p))==sha,'broken attachment')
            protected.add(src/p)
        retired=(d/'retired.json').exists()
        require(not retired or data(d,'retired.json')['seal']==order[ident],'invalid retirement')
        hashes=[]
        for p in f['records']:
            m=data(d,p)
            if p.startswith('original/') and m['sha'] is not None:
                hashes.append(m['sha'])
            if p=='full.json' or p.startswith(('after-','pending-tree-')):
                require(m['files'] and fingerprint(m['files'])==m['digest'],'bad manifest')
                hashes.extend(s for s in m['files'].values() if not m.get('partial') or s is not None)
            if p.startswith('done-'):
                require(uid(p[5:-5]),'wrong scratch')
                if f.get('status')=='pass':
                    add(d/'scratch'/p[5:-5],m['files'],ident)
        if not retired and (f.get('pin') or (d/'pin.json').exists()):
            pinned.add(ident)
        closed[ident]=(f,retired,hashes)
    for run in names(ARCHIVE/'runs'):
        if not uid(run):
            continue
        folder=ARCHIVE/'runs'/run
        if not (folder/'plan.json').exists():
            continue
        plan=data(folder,'plan.json')
        if plan.get('project')!=OWNER:
            continue
        owned.append(folder)
        ident=plan.get('batch')
        r=data(folder,'result.json') if (folder/'result.json').exists() else None
        if not r or r['status']!='pass' or r['batch']!=ident or r['run']!=run:
            if ident and (not r or r['status']!='fail' or r['run']!=run or r['batch']!=ident or ident not in closed or run not in closed[ident][0].get('resolved',[])):
                blocked.add(ident)
            continue
        if not (folder/'receipt.json').exists():
            if ident:
                blocked.add(ident)
            continue
        receipt=data(folder,'receipt.json')
        require(receipt['project']==OWNER and receipt['run']==run and receipt['hash']==digest(raw(folder,'result.json')) and receipt['plan']==digest(raw(folder,'plan.json')),'invalid run receipt')
        allowed=tuple(f'scratch-{i}/' for i in range(len(r['steps'])))
        require(all(p.startswith(allowed) for p in r.get('scratch',{})),'unknown step')
        if not ident or ident in closed and closed[ident][0].get('status')=='pass':
            runs.append((folder,r,ident))
    for folder,r,ident in runs:
        if ident not in blocked:
            add(folder,r.get('scratch',{}),ident)
    ordinary=[]
    for ident in order:
        f,retired,_=closed[ident]
        if retired or f['status']=='cancelled':
            continue
        if f['point']!='per-file':
            last_full=ident
        if f['changed'] and ident not in pinned|blocked:
            ordinary.append(ident)
    window=set(ordinary[-keep:])
    retire=[]
    for ident in [*order,*opened]:
        _,retired,hashes=closed[ident]
        if not retired and not opened and ident not in window|blocked|pinned and ident!=last_full:
            retire.append(ident)
        for sha in hashes:
            if retired and not obj(sha).exists():
                continue
            if sha not in sizes:
                sizes[sha]=len(content(sha))
            if not retired:
                logical+=sizes[sha]
            refs.setdefault(sha,set()).add(ident)
    eligible=set(retire)
    for sha,ids in refs.items():
        if not opened and all(i in eligible or closed[i][1] for i in ids):
            files.append(dict(path=str(obj(sha)),sha=sha,batch=sorted(ids),reason='no retained references',size=sizes[sha]))
    files.extend(t for t in temporary if not opened and Path(t['path']) not in protected and t['batch'] not in blocked)
    for name in names(ARCHIVE/'migration'):
        folder=ARCHIVE/'migration'/name
        if uid(name) and (folder/'plan.json').exists() and data(folder,'plan.json').get('project')==OWNER:
            owned.append(folder)
    for folder in owned:
        for p,n in walk(folder):
            total+=n
            if re.search(r'^scratch(-\d+)?/',p):
                temp+=n
    files.sort(key=lambda t:t['path'])
    stored=sum(sizes[s] for s,ids in refs.items() if any(not closed[i][1] for i in ids))
    modes=(policy.get('cleanup'),os.getenv('PL_CLEANUP'))
    mode=('auto' if modes==('auto','auto') else 'confirm') if set(modes)<={'auto','confirm'} else 'manual'
    if re.search(r'禁止[^。\n]{0,35}批量删除|禁止递归删除|仅可手动清理',checked(ROOT,'AGENTS.md').read_text(encoding='utf8')):
        mode='manual'
    plan=digest(json.dumps([OWNER,str(ARCHIVE),keep,mode,list(order.items()),retire,[[f['path'],f['sha']] for f in files]],ensure_ascii=False,separators=(',',':')))
    result=dict(project=str(ROOT),archive=str(ARCHIVE),bytes=total,temp=temp,logical=logical,saved=logical-stored,ordinary=len(ordinary),
                keep=keep,pinned=len(pinned),open=opened,legacy=legacy,failed=sorted(blocked),lastFull=last_full,retire=retire,mode=mode,
                plan=plan,count=len(files),reclaimable=sum(f['size'] for f in files))
    if detail:
        result.update(files=files,retained=[i for i in order if i not in eligible and not closed[i][1]])
    return result

def cleanup(args,remove=Path.unlink):
    plan=inspect(True)
    if not args:
        return plan
    require(list(args)==['prepare' if plan['mode']=='manual' else 'apply',plan['plan']],'manual only or stale plan')
    seals=history()
    for ident in plan['retire']:
        save(ARCHIVE/'batches'/ident/'retired.json',dict(seal=seals[ident]))
    stage=outside(HOME/'manual'/unique()) if args[0]=='prepare' else None
    if stage:
        moves=[dict(source=f['path'],target=str(stage/unique()),sha=f['sha']) for f in plan['files']]
        save(stage/'moves.json',moves)
        for f,m in zip(plan['files'],moves):
            f['destination']=m['target']
    for f in plan['files']:
        p=Path(f['path'])
        require(digest(raw(ARCHIVE,p.relative_to(ARCHIVE).as_posix()))==f['sha'],'candidate changed')
        require(not f.get('busy') or not Path(f['busy']).exists(),'scratch busy')
        if stage:
            target=outside(Path(f.pop('destination')))
            require(not target.exists(),'staging conflict')
            p.rename(target)
            f['path']=str(target)
        else:
            remove(p)
    if stage:
        save(stage/'plan.json',plan)
        return dict(plan,manual=True,directory=str(stage))
    return dict(retired=plan['retire'],processed=plan['count'])

