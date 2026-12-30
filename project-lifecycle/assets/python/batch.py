"""Immutable per-run records. Only explicit output directories are created."""
from collections import Counter
import re
from plan import contract
from impact import impact, require_coverage
import time
from pathlib import Path
from files import (ROOT, ARCHIVE, checked, digest, require, included, scan, outside,
                   save, gather, unique, snapshot, verify_snapshot, read, fingerprint)

LEVELS={'L0':0,'L1':0,'L2':2,'L3':3}

def now():
    return time.time_ns()//1000000

def location(name,group='batches'):
    require(re.fullmatch('[a-f0-9-]{36}',name),'invalid BATCH_ID')
    return outside(ARCHIVE/group/name)

def state(name,opened=True):
    d=location(name)
    b=read(checked(d,'batch.json'))
    require(b['id']==name and b['project']==digest(str(ROOT)) and b['level'] in LEVELS,'wrong batch')
    require(not opened or not (d/'final.json').exists(),'batch closed')
    if (d/'final.json').exists():
        final=read(checked(d,'final.json'))
        require(final['id']==name and final['status']=='pass' and digest(checked(d,final['report']).read_bytes())==final['evidence'],'final record mismatch')
    return d,b

def originals(d):
    store=outside(d/'original')
    old={}
    if store.exists():
        for item in store.iterdir():
            v=read(checked(store,item.name+'/meta.json'))
            p=v['file']
            require(digest(p)==item.name,'wrong original')
            require(v['sha'] is not None or not (item/'tree').exists(),'missing original digest')
            if v['sha'] is not None:
                verify_snapshot(item/'tree',{p:v['sha']})
            old[p]=v['sha']
    return old

def file_hash(p):
    try:
        data=checked(ROOT,p).read_bytes()
    except FileNotFoundError:
        return None
    scan(data,p)
    return digest(data)

def extend(d,paths):
    old=originals(d)
    require(all(included(p) and p!='__proto__' for p in paths),'outside backup scope')
    for p in paths:
        if p in old:
            continue
        store=d/'original'/digest(p)
        sha=file_hash(p)
        if sha is not None:
            snapshot(store/'tree',{p:sha})
        save(store/'meta.json',dict(file=p,sha=sha))
        old[p]=sha

def full(d,level,point):
    files=gather()
    snapshot(d/'before',files)
    require(files==gather(),'unstable source')
    save(d/'full.json',dict(files=files,level=level,point=point,time=now()))

def validate(d,b):
    small=originals(d)
    if (d/'full.json').exists():
        f=read(checked(d,'full.json'))
        verify_snapshot(d/'before',f['files'])
        require(f['level'] in ('L2','L3') and f['level']>=b['level'],'invalid snapshot level')
        if (d/'L3.json').exists():
            f['level']='L3'
        return f,small
    require(b['level']<'L2' and small,'backup incomplete')
    return dict(files=small,level=b['level'],point='per-file'),small

def inventory(base):
    return gather() if base['level']>='L2' else {p:file_hash(p) for p in base['files']}

def finalize(name,run,report):
    d,b=state(name)
    base,small=validate(d,b)
    files=inventory(base)
    level=base['level']
    old=base['files']
    changed=sorted(p for p in files.keys()|old.keys()|small.keys() if files.get(p)!=old.get(p) or p in small and small[p]!=files.get(p))
    stamp=fingerprint(files)
    n=LEVELS[level]
    result=dict(id=name,level=level,point=base['point'],changed=changed,digest=stamp,kind=b['kind'],time=now())
    r=read(Path(report))
    require(r.get('escalate') is not True,'escalate first')
    signals=['regression','architecture','slow-tests','drift','budget','open-issues','performance']
    result['signals']=[s for s in signals if s in r.get('signals',[])]
    result.update(risk=r.get('risk') is True or bool(set(result['signals'])&{'regression','architecture'}),unknown=r.get('unknown') is True)
    import json
    scan(json.dumps(r,ensure_ascii=False).encode(),'review.json')
    proof=d/('evidence-'+unique()+'.json')
    require(r.get('digest')==stamp and r.get('id')==name,'wrong confirmation')
    require(type(r.get('blockers',0)) is int,'expected integer blocker count')
    if level!='L0':
        verified=set()
        for key in (run.split(',') if level=='L1' else [run]):
            folder=location(key,'runs')
            ev=read(checked(folder,'result.json'))
            plan=read(checked(folder,'plan.json'))
            import sys
            require(ev['run']==key and ev['digest']==plan['digest'] and ev['mode']==plan['mode'] and ev['python']==sys.version and ev['platform']==sys.platform,'invalid evidence')
            tests,signature=contract(ev['mode'],ev['mod'])
            require(tests==plan['tests'] and signature==ev['signature']==plan['signature'],'stale verification plan')
            require(plan['tests'] and len(plan['tests'])==len(ev['steps']),'missing steps')
            for t,s in zip(plan['tests'],ev['steps']):
                require(t['id']==s['name'] and s['exit']==0 and s['ok'] is True and s['passed']==t['count'] and digest(checked(folder,s['log']).read_bytes())==s['logDigest'],'invalid step')
            require(ev['batch']==name and ev['status']=='pass' and ev['digest']==stamp,'invalid final evidence')
            require(ev['mode'] in {'L1':['unit'],'L2':['check','verify'],'L3':['verify']}[level],'wrong evidence mode')
            verified.add(ev['mod'])
        if level=='L1':
            manifest='scripts/manifest.json'
            prior=read(checked(d,'original/'+digest(manifest)+'/tree/'+manifest)) if small.get(manifest) else None
            require_coverage(changed,verified,prior)
            result['modules']=sorted(verified)
    if not n:
        require(r.get('blockers',0)==0 and r.get('passed') is True and r['summary'].strip(),'targeted evidence required')
    else:
        require(r.get('blockers')==0 and r.get('specialistsPassed') is True,'missing clearance')
        valid=set()
        for a in r.get('reviews',[]):
            reviewer=a['reviewer'].strip().lower()
            require(reviewer and reviewer!='main' and a['digest']==stamp and a['scope'].strip() and a['evidence'].strip() and a['status']=='pass','review incomplete')
            valid.add(reviewer)
        pending=len(valid)<n
        tree=('pending-' if pending else 'after-')+unique()
        snapshot(d/tree,files)
        require(gather()==files,'candidate changed')
        result.update(tree=tree,reviewers=len(valid),run=run,status='pending' if pending else 'pass')
        if pending:
            save(proof,r)
            result['report']=proof.name
            save(d/(tree+'.json'),result)
            return result
    require(inventory(base)==files,'candidate changed')
    save(proof,r)
    result.update(status='pass',run=run,report=proof.name,evidence=digest(proof.read_bytes()))
    save(d/'final.json',result)
    if b['kind']=='work' and changed:
        cycle=batch('screen',[])
        if (cycle['last'] or {}).get('through')==name:
            result['screen']=cycle['last']
    return result

def screen(rows):
    seen=set()
    interval,quiet,pending,last=5,0,[],None
    for r in rows:
        if r['id'] in seen or r['status']!='pass' or r['kind']!='work' or not r['changed']:
            continue
        seen.add(r['id'])
        pending.append(r)
        if r.get('risk'):
            interval=3
        if len(pending)<interval:
            continue
        counts=Counter(p for row in pending for p in set(row['changed']))
        hot=sorted(k for k in counts if counts[k]>=3)
        risky=any(x.get('risk') for x in pending)
        unknown=any(x.get('unknown') for x in pending)
        signals=sorted({s for row in pending for s in row.get('signals',[])})
        quiet=0 if hot or risky or unknown or signals else quiet+1
        interval=3 if risky else 10 if quiet>=2 else 5
        last=dict(through=r['id'],interval=interval,signals=signals,hot=hot[:3],state='unknown' if unknown else 'inspect' if risky or hot or signals else 'quiet')
        pending=[]
    return dict(interval=interval,remaining=interval-len(pending),last=last)

def batch(action,args):
    if action=='screen':
        folder=outside(ARCHIVE/'batches')
        rows=[read(checked(state(f.name,False)[0],'final.json')) for f in folder.iterdir() if (f/'final.json').exists() and read(checked(location(f.name),'batch.json'))['project']==digest(str(ROOT))] if folder.exists() else []
        return screen(sorted(rows,key=lambda r:r['time']))
    name,*rest=args
    if action=='before':
        kind,*paths=rest
        require(name in LEVELS and kind in ('work','format','maintenance'),'before LEVEL work|maintenance|format [paths]')
        require(name>='L2' or paths,'paths required')
        ident=unique()
        d=location(ident)
        save(d/'batch.json',dict(id=ident,level=name,kind=kind,project=digest(str(ROOT)),time=now()))
        if name<'L2':
            extend(d,paths)
        else:
            full(d,name,'start')
        return dict(BATCH_ID=ident,level=name)
    if action=='after':
        return finalize(name,*rest)
    require(action in ('status','extend','escalate'),'unknown command')
    d,b=state(name,action!='status')
    if action=='extend':
        extend(d,rest)
    if action=='escalate':
        level=rest[0]
        require(level in ('L2','L3'),'expected L2 or L3')
        if validate(d,b)[0]['level']<'L2':
            full(d,level,'upgrade')
        if level=='L3' and not (d/'L3.json').exists():
            save(d/'L3.json',dict(id=name))
    base,small=validate(d,b)
    files=inventory(base)
    stamp=fingerprint(files)
    draft=dict(passed=False,summary='') if base['level']<'L2' else dict(blockers=None,specialistsPassed=False,reviews=[])
    result=dict(id=name,level=base['level'],point=base['point'],files=list(small),digest=stamp,
                reviewDraft=dict(id=name,digest=stamp,**draft),closed=(d/'final.json').exists())
    if base['level']=='L1':
        changed=[p for p in files if files[p]!=base['files'][p]]
        result['impact']=impact(changed)
        manifest='scripts/manifest.json'
        if small.get(manifest):
            prior=read(checked(d,'original/'+digest(manifest)+'/tree/'+manifest))
            result['impact']['modules']=sorted(set(result['impact']['modules']+impact(changed,prior)['modules']))
    return result
