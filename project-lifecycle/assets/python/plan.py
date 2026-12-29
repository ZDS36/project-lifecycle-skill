import json
import re
import sys
from files import CONFIG, ROOT, checked, digest, gather, require, scan

def contract(mode,mod):
    require(mode in ('unit','check','verify'),'invalid mode')
    inputs={'scripts/manifest.json',*('scripts/'+m+'.py' for m in ('lifecycle','files','batch','navigation','plan'))}
    registered = set(CONFIG.get('testHelpers', []))
    files=set()
    ids=set()
    for t in CONFIG['tests']+CONFIG['special']:
        require(re.fullmatch(r'[\w.-]+',t['id']) and type(t['count'])==int and t['count']>0,'invalid test declaration')
        name=str(checked(ROOT,t['file'])).lower()
        require(t['id'] not in ids and name not in files,'duplicate test file or id')
        ids.add(t['id'])
        registered.add(t['file'])
        files.add(name)
    tests=[t for t in CONFIG['tests'] if mode!='unit' or t['id']==mod]
    require(tests,'missing suite')
    if mode=='verify':
        require(CONFIG['special'],'missing integration')
        tests+=CONFIG['special']
    if mode!='unit':
        for p in gather():
            f=ROOT/p
            if p.endswith('.py') and f.name!='__init__.py' and (f.name.startswith('test') or f.name.endswith('_test.py') or set(f.parts[len(ROOT.parts):-1])&{'test','tests','spec'}):
                require(p in registered,'undispatched test: '+p)
    for t in tests:
        inputs.add(t['file'])
        inputs.update(t.get('inputs',[]))
        for row in CONFIG['map']:
            if row['test']==t['file']:
                inputs.add(row['file'])
                inputs.update(row.get('related',[]))
    inputs.update(p for p in ('pyproject.toml','requirements.txt','uv.lock') if (ROOT/p).exists())
    stamps={}
    for p in sorted(inputs):
        data=checked(ROOT,p).read_bytes()
        scan(data,p)
        stamps[p]=digest(data)
    return tests,digest(json.dumps([tests,stamps,sys.version,sys.platform,sys.executable]))
