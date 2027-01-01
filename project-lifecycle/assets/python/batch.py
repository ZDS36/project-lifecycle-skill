"""Immutable per-run records. Only explicit output directories are created."""
from collections import Counter
import archive as store
import json
import re
from plan import contract
from impact import impact, require_coverage
import time
from pathlib import Path
from files import (ROOT, ARCHIVE, CONFIG, checked, digest, require, included, scan, outside,
                   save, gather, unique, verify_snapshot, read, fingerprint)

LEVELS={'L0':0,'L1':0,'L2':2,'L3':3}

def now():
    return time.time_ns()//1000000

def location(name,group='batches'):
    require(re.fullmatch('[a-f0-9-]{36}',name),'invalid BATCH_ID')
    return outside(ARCHIVE/group/name)

def state(name,opened=True):
    d=location(name)
    b=read(checked(d,'batch.json'))
    require(b.get('format',2)==2,'unknown archive version')
    require(b['id']==name and b['project']==digest(str(ROOT)) and b['level'] in LEVELS,'wrong batch')
    require(not opened or not (d/'final.json').exists(),'batch closed')
    if (d/'final.json').exists():
        final=read(checked(d,'final.json'))
        require(final['id']==name and (final['status']=='cancelled' or
                final['status']=='pass' and digest(checked(d,final['report']).read_bytes())==final['evidence']),'final record mismatch')
    elif b.get('format')==2:
        require(name not in store.history(),'missing final record')
    return d,b

def modern(d):
    return read(checked(d,'batch.json')).get('format')==2

def prior_manifest(d,p,small):
    if modern(d):
        return json.loads(store.content(small[p]))
    return read(checked(d,'original/'+digest(p)+'/tree/'+p))

def originals(d):
    v2=modern(d)
    folder=outside(d/'original')
    old={}
    if folder.exists():
        for item in folder.iterdir():
            v=read(checked(folder,item.name+'/meta.json'))
            p=v['file']
            require(digest(p)==item.name,'wrong original')
            require(v['sha'] is not None or not (item/'tree').exists(),'missing original digest')
            if v['sha'] is not None:
                if v2:
                    store.content(v['sha'])
                else:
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
        folder=d/'original'/digest(p)
        sha=file_hash(p)
        if sha is not None:
            store.capture({p:sha})
        save(folder/'meta.json',dict(file=p,sha=sha))
        old[p]=sha

def full(d,level,point):
    files=gather()
    store.capture(files)
    require(files==gather(),'unstable source')
    save(d/'full.json',dict(files=files,digest=fingerprint(files),level=level,point=point,time=now()))

def validate(d,b):
    small=originals(d)
    if (d/'full.json').exists():
        f=read(checked(d,'full.json'))
        if b.get('format')==2:
            store.validate_objects(f)
        else:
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
            prior=prior_manifest(d,manifest,small) if small.get(manifest) else None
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
        tree=('pending-tree-' if pending else 'after-')+unique()+'.json'
        save(d/tree,dict(files=files,digest=store.capture(files)))
        require(gather()==files,'candidate changed')
        result.update(tree=tree,reviewers=len(valid),run=run,status='pending' if pending else 'pass')
        if pending:
            save(proof,r)
            result['report']=proof.name
            result['evidence']=digest(proof.read_bytes())
            store.seal(d,b,r,result)
            result.pop('records')
            stamp=digest(json.dumps(result,ensure_ascii=False,separators=(',',':')))
            save(d/('pending-review-'+stamp+'.json'),result)
            result.pop('runs')
            result.pop('attachments')
            return result
    require(r.get('release') is not True or level=='L3','release requires L3')
    if r.get('pin') is True and level<'L2':
        present={p:s for p,s in files.items() if s is not None}
        if present:
            store.capture(present)
        result['tree']='after-'+unique()+'.json'
        save(d/result['tree'],dict(files=files,digest=stamp,partial=True))
    require(inventory(base)==files,'candidate changed')
    save(proof,r)
    result.update(status='pass',run=run,report=proof.name,evidence=digest(proof.read_bytes()))
    store.seal(d,b,r,result)
    seed=store.latest()
    cycle=screen([result],seed) if seed else screen([*rows(),result],{})
    if seed and (cycle['last'] or {}).get('through')==name:
        rows()
    keep=CONFIG.get('archive',{}).get('keep',10)
    counted=bool(changed and not result['pin'])
    cycle['count']=(seed or {}).get('count',0)+int(counted)
    if counted and type(keep)==int and keep>0 and cycle['count']>keep and (cycle['count']-1)%keep==0:
        result['rotation']='check'
    result['cycle']=cycle
    save(d/'final.json',result)
    for p in ('cycle','records','runs','attachments'):
        result.pop(p,None)
    if (cycle['last'] or {}).get('through')==name:
        result['screen']=cycle['last']
    return result

def rows():
    old,current,order=[],{},store.history()
    for ident in store.batch_ids():
        if not (location(ident)/'final.json').exists():
            continue
        d,b=state(ident,False)
        if b.get('format')==2:
            current[ident]=store.check_closed(d,ident,order)
        else:
            old.append(read(checked(d,'final.json')))
    require(len(order)==len(current),'incomplete history')
    return sorted(old,key=lambda r:r['time'])+[current[i] for i in order]

def screen(rows,seed=None):
    seen=set()
    interval,quiet,pending,last=5,0,[],None
    if seed:
        interval,quiet,pending,last=seed['interval'],seed['quiet'],seed['pending'],seed['last']
    for r in rows:
        if r['id'] in seen or r['status']!='pass' or r['kind']!='work' or not r['changed']:
            continue
        seen.add(r['id'])
        pending.append({k:r.get(k) for k in ('id','changed','risk','signals','unknown')})
        if r.get('risk'):
            interval=3
        if len(pending)<interval:
            continue
        counts=Counter(p for row in pending for p in set(row['changed']))
        hot=sorted(k for k in counts if counts[k]>=3)
        risky=any(x.get('risk') for x in pending)
        unknown=any(x.get('unknown') for x in pending)
        signals=sorted({s for row in pending for s in (row.get('signals') or [])})
        quiet=0 if hot or risky or unknown or signals else quiet+1
        interval=3 if risky else 10 if quiet>=2 else 5
        last=dict(through=r['id'],interval=interval,signals=signals,hot=hot[:3],state='unknown' if unknown else 'inspect' if risky or hot or signals else 'quiet')
        pending=[]
    return dict(interval=interval,remaining=interval-len(pending),last=last,**(dict(quiet=quiet,pending=pending) if seed is not None else {}))

def batch(action,args):
    if action=='screen':
        return screen(rows())
    if action=='status' and list(args)==['--open']:
        return store.open_ids()
    name,*rest=args
    if action=='before':
        kind,*paths=rest
        require(name in LEVELS and kind in ('work','format','maintenance'),'before LEVEL work|maintenance|format [paths]')
        require(name>='L2' or paths,'paths required')
        require(all(included(p) and p!='__proto__' for p in paths),'outside backup scope')
        ident=unique()
        d=outside(ARCHIVE/'batches'/('.building-'+ident))
        save(d/'batch.json',dict(id=ident,format=2,level=name,kind=kind,project=digest(str(ROOT)),time=now()))
        if name<'L2':
            extend(d,paths)
        else:
            full(d,name,'start')
        d.rename(location(ident))
        return dict(BATCH_ID=ident,level=name)
    if action not in ('status','restore'):
        require(modern(state(name,False)[0]),'complete legacy work with its original runner')
    if action=='after':
        return finalize(name,*rest)
    d,b=state(name,action not in ('status','restore','pin'))
    closed=(d/'final.json').exists()
    final=store.check_closed(d,name) if modern(d) and closed else None
    cancelled=dict(id=name,status='cancelled',closed=True)
    if action=='cancel':
        # Keep originals and pending evidence without accepting unfinished edits.
        base,_=validate(d,b)
        record=dict(cancelled,time=now(),point=base['point'],cycle=store.latest())
        store.seal(d,b,dict(pin=True),record)
        save(d/'final.json',record)
        return cancelled
    if final and final['status']=='cancelled':
        require(action in ('status','restore'),'batch cancelled')
        if action=='status':
            return cancelled
    if (d/'retired.json').exists():
        require(action=='status','retired')
        return dict(id=name,closed=True,retired=True,restorable=False)
    if action=='restore':
        return store.restore(d,b,*rest)
    if action=='pin':
        require(closed and modern(d),'expected a closed v2 batch')
        save(d/'pin.json',dict(id=name))
        return dict(id=name,pinned=True)
    if action in ('scratch','done'):
        require(modern(d),'legacy batch')
        return store.scratch(d,*rest)
    require(action in ('status','extend','escalate'),'unknown command')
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
            prior=prior_manifest(d,manifest,small)
            result['impact']['modules']=sorted(set(result['impact']['modules']+impact(changed,prior)['modules']))
    return result
