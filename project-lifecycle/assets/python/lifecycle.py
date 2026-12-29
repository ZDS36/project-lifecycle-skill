import sys
sys.dont_write_bytecode=True
sys.pycache_prefix=__file__+'.unused-cache'
import hashlib
from plan import contract
import os
import json
import re
import subprocess
import time
from files import (ARCHIVE,CONFIG,ROOT,checked,export_tree,fingerprint,gather,
                   redact,require,save,unique,write)
from batch import batch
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
    tests,signature=contract(mode,mod)
    if mode!='unit':
        guard()
        for p in gather():
            if p.endswith('.py'):
                compile(checked(ROOT,p).read_bytes(),p,'exec')
    save(folder/'plan.json',dict(tests=tests,mode=mode,digest=stamp,signature=signature,mod=mod))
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
        passed=code==0 and counts==[str(t['count'])] and raw.rstrip().endswith('\nOK')
        log=f'{len(steps)}.log'
        write(folder/log,redact(raw))
        if not passed:
            print(t['id'],log,redact(raw)[:1600],file=sys.stderr)
        steps.append(dict(name=t['id'],ms=round(1000*(time.monotonic()-start)),exit=code,log=log,logDigest=hashlib.sha256(redact(raw).encode()).hexdigest(),expected=t['count'],passed=t['count'] if passed else 0,ok=passed))
    ok=len(steps)==len(tests) and all(s['ok'] for s in steps) and target()==stamp and contract(mode,mod)[1]==signature
    result=dict(status='pass' if ok else 'fail',mode=mode,signature=signature,mod=mod,batch=ident,run=run,digest=stamp,steps=steps,python=sys.version,platform=sys.platform)
    save(folder/'result.json',result)
    return dict(result,steps=[[s['name'],s['ms'],s['ok']] for s in steps],passed=sum(s['passed'] for s in steps))

USAGE = {
    'unit': (1, 2), 'check': (0, 1), 'verify': (0, 1), 'audit': (0, 0),
    'sync-map': (0, 1), 'refs': (1, 1), 'check-git': (0, 0), 'export-clean': (1, 2),
    'before': (2, sys.maxsize), 'extend': (2, sys.maxsize), 'escalate': (2, 2),
    'status': (1, 1), 'after': (3, 3), 'screen': (0, 0),
}

def main(action=None,*args):
    if action in ('--help','-h') and not args:
        return dict(commands=list(USAGE), guide='README.md#离线验收')
    require(action in USAGE, 'unknown command; use --help')
    lo, hi = USAGE[action]
    require(lo <= len(args) <= hi, 'invalid arguments for '+action+'; see README.md')
    for i, arg in enumerate(args):
        placeholder = action == 'after' and i == 1 and arg == '-'
        require(arg.strip() and (not arg.lstrip().startswith('-') or action == 'sync-map' or placeholder),
                'invalid argument for '+action)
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
    if action=='audit':
        return guard()
    if action=='check-git':
        return git()
    if action=='export-clean':
        return export_tree(*args)
    return batch(action,list(args))

if __name__=='__main__':
    try:
        result=main(*sys.argv[1:])
        print(json.dumps(result,ensure_ascii=False))
        sys.exit(0 if result.get('status','pass')=='pass' else 1)
    except Exception as exc:
        print(json.dumps(dict(status='blocked',reason=redact(str(exc))),ensure_ascii=False),file=sys.stderr)
        sys.exit(2)
