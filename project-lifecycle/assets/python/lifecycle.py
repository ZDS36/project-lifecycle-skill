import sys
sys.dont_write_bytecode=True
sys.pycache_prefix=__file__+'.unused-cache'
import hashlib
from plan import contract
from impact import query, business_tests
from pathlib import Path
import os
import json
import re
import subprocess
import time
from files import (ARCHIVE,CONFIG,ROOT,checked,export_tree,fingerprint,gather,
                   redact,require,save,unique,write)
from batch import batch
import archive
from files import digest
from navigation import git,guard,refs,sync

def run_tests(mode,mod,ident):
    run=unique()
    folder=ARCHIVE/'runs'/run
    def target():
        if ident and mode=='unit':
            return batch('status',[ident])['digest']
        return fingerprint(gather())
    stamp=target()
    if ident and mode!='unit':
        require(batch('status',[ident])['digest']==stamp,'wrong batch scope')
    business=business_tests() if mode=='verify' else []
    changes=[]
    tests,signature=contract(mode,mod)
    if mode!='unit':
        guard()
        for p in gather():
            if p.endswith('.py'):
                compile(checked(ROOT,p).read_bytes(),p,'exec')
    def register():
        if ident:
            require(not batch('status',[ident])['closed'],'batch closed')
        save(folder/'plan.json',dict(project=digest(str(ROOT)),batch=ident,tests=tests,mode=mode,digest=stamp,signature=signature,mod=mod))
        return {}
    if ident:
        archive.transaction(register)
    else:
        register()
    steps=[]
    for t in tests:
        checked(ROOT,t['file'])
        require(type(t['count'])==int and t['count']>0,'expected count required')
        tmp=folder/f'scratch-{len(steps)}'
        tmp.mkdir()
        env=dict(os.environ,PL_TEMP=str(tmp),TMP=str(tmp),TEMP=str(tmp),TMPDIR=str(tmp),
                 PL_HOST='127.0.0.1',PL_PORT='0',PL_OFFLINE='1',PYTHONUTF8='1')
        start=time.monotonic()
        try:
            cmd=[sys.executable,'-B','-X','pycache_prefix='+str(tmp/'cache'),'-m','unittest','-v',t['file']]
            r=subprocess.run(cmd,capture_output=True,cwd=ROOT,env=env,timeout=CONFIG['timeoutMs']/1000)
            raw=(r.stdout+b'\n'+r.stderr).decode('utf8',errors='replace')
            code=r.returncode
        except subprocess.TimeoutExpired:
            raw,code='timeout',None
        counts=re.findall(r'^Ran (\d+) tests? in ',raw,re.M)
        observed=int(counts[0]) if len(counts)==1 else None
        if observed!=t['count']:
            changes.append(dict(name=t['id'],expected=t['count'],observed=observed))
        passed=code==0 and counts==[str(t['count'])] and raw.rstrip().endswith('\nOK')
        log=f'{len(steps)}.log'
        write(folder/log,redact(raw))
        if not passed:
            print(t['id'],log,redact(raw)[:1600],file=sys.stderr)
        steps.append(dict(name=t['id'],ms=round(1000*(time.monotonic()-start)),exit=code,log=log,logDigest=hashlib.sha256(redact(raw).encode()).hexdigest(),expected=t['count'],passed=t['count'] if passed else 0,ok=passed))
    ok=len(steps)==len(tests) and all(s['ok'] for s in steps) and target()==stamp and contract(mode,mod)[1]==signature
    result=dict(status='pass' if ok else 'fail',mode=mode,signature=signature,mod=mod,batch=ident,run=run,digest=stamp,steps=steps,python=sys.version,platform=sys.platform)
    result['countChanges']=changes
    if mode=='verify':
        result.update(coverage='registered' if business else 'framework',business=business)
    if ok:
        result['scratch']={}
        for i in range(len(steps)):
            part=f'scratch-{i}'
            result['scratch'].update({part+'/'+p:v for p,v in archive.inventory(folder/part).items()})
    save(folder/'result.json',result)
    if ok:
        save(folder/'receipt.json',dict(project=digest(str(ROOT)),run=run,hash=digest(checked(folder,'result.json').read_bytes()),plan=digest(checked(folder,'plan.json').read_bytes())))
    result.pop('scratch',None)
    return dict(result,steps=[[s['name'],s['ms'],s['ok']] for s in steps],passed=sum(s['passed'] for s in steps))

def verify_export(dest):
    require(business_tests(),'register business tests before verifying an export')
    source=run_tests('verify',None,None)
    if source['status']!='pass':
        return source
    copy=export_tree(dest)
    require(source['digest']==copy['digest'],'source changed before export')
    clean_env={k:v for k,v in os.environ.items() if k.upper() in (
        'SYSTEMROOT','WINDIR','COMSPEC','PATH','PATHEXT','LANG','LC_ALL','TEMP','TMP','TMPDIR')}
    clean_env.update(PROJECT_ARCHIVE_ROOT=str(ARCHIVE),PYTHONUTF8='1',PYTHONNOUSERSITE='1')
    r=subprocess.run([sys.executable,'-B','scripts/lifecycle.py','verify'],cwd=dest,capture_output=True,
                     timeout=max(60,(len(source['steps'])+2)*CONFIG['timeoutMs']/1000),
                     env=clean_env)
    require(r.returncode==0,'clean copy verification failed: '+redact(r.stderr.decode('utf8','replace'))[:400])
    clean=json.loads(r.stdout)
    require(clean['status']=='pass' and clean['digest']==copy['digest'] and clean['passed']==source['passed']
            and clean['business']==source['business'] and fingerprint(gather())==copy['digest']
            and fingerprint(gather(Path(dest).resolve(),strict=True))==copy['digest'],'verification mismatch')
    copy.update(status='pass',verified=True,sourceRun=source['run'],cleanRun=clean['run'],
                business=clean['business'],passed=clean['passed'])
    return copy

USAGE = {
    'space':(0,0),'cleanup':(0,2),'scratch':(1,1),'done':(2,2),'restore':(2,3),'pin':(1,1),
    'impact': (1,1), 'verify-export': (1,1),
    'unit': (1, 2), 'check': (0, 1), 'verify': (0, 1), 'audit': (0, 0),
    'sync-map': (0, 1), 'refs': (1, 1), 'check-git': (0, 0), 'export-clean': (1, 2),
    'before': (2, sys.maxsize), 'extend': (2, sys.maxsize), 'escalate': (2, 2),
    'status': (1, 1), 'cancel': (1, 1), 'after': (3, 3), 'screen': (0, 0),
}

def main(action=None,*args):
    if action in ('--help','-h') and not args:
        return dict(commands=list(USAGE), guide='README.md#离线验收')
    require(action in USAGE, 'unknown command; use --help')
    lo, hi = USAGE[action]
    require(lo <= len(args) <= hi, 'invalid arguments for '+action+'; see README.md')
    for i, arg in enumerate(args):
        placeholder = action == 'after' and i == 1 and arg == '-'
        placeholder=placeholder or (action=='status' and arg=='--open') or (action=='restore' and i==2 and arg in ('--before','--after','--original'))
        require(arg.strip() and (not arg.lstrip().startswith('-') or action == 'sync-map' or placeholder),
                'invalid argument for '+action)
    if action=='restore' and len(args)==3:
        require(args[2] in ('--before','--after','--original'),'unknown restore point')
    if action=='cleanup' and args:
        require(len(args)==2 and args[0] in ('prepare','apply'),'invalid cleanup')
    if action == 'sync-map':
        require(not args or args == ('--check',), 'expected --check')
    if action == 'before' and args[0] in ('L2','L3'):
        require(len(args) == 2, 'full backup does not take paths')
    if action in ('unit','check','verify'):
        mod,ident=(list(args)+[None,None])[:2]
        return run_tests(action,mod,ident if action=='unit' else mod)
    if action=='sync-map':
        return sync('--check' in args)
    if action=='refs':
        return refs(*args)
    if action=='impact':
        return query(*args)
    if action=='verify-export':
        return verify_export(*args)
    if action=='audit':
        return guard()
    if action=='check-git':
        return git()
    if action=='export-clean':
        return export_tree(*args)
    if action=='space':
        return archive.inspect()
    if action=='cleanup':
        return archive.transaction(lambda:archive.cleanup(args)) if args else archive.cleanup([])
    if action in ('status','screen'):
        return batch(action,list(args))
    result=archive.transaction(lambda:batch(action,list(args)))
    if action=='after' and result['status']=='pass' and (result.pop('rotation',None) or CONFIG.get('archive',{}).get('cleanup') in ('auto','confirm') and os.getenv('PL_CLEANUP') in ('auto','confirm')):
        try:
            plan=archive.inspect()
            if plan['count'] or plan['retire']:
                if plan['mode']=='auto':
                    archive.transaction(lambda:archive.cleanup(['apply',plan['plan']]))
                else:
                    result['cleanup']={k:plan[k] for k in ('mode','plan','count','reclaimable')}
        except Exception:
            result['cleanup']='deferred'
    return result

if __name__=='__main__':
    try:
        result=main(*sys.argv[1:])
        print(json.dumps(result,ensure_ascii=True))
        sys.exit(0 if result.get('status','pass') in ('pass','cancelled') else 1)
    except Exception as exc:
        print(json.dumps(dict(status='blocked',reason=redact(str(exc))),ensure_ascii=True),file=sys.stderr)
        sys.exit(2)
