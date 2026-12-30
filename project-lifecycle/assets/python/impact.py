"""Query registered dependencies without scanning the repository."""
from collections import defaultdict
from files import CONFIG, require, rel, ROOT, checked

def validate_paths(inventory=None):
    names, entries = {}, set()
    for t in CONFIG['tests'] + CONFIG['special']:
        entries.add(t['file'])
        entries.update(t.get('inputs', []))
    for row in CONFIG['map']:
        entries.update((row['file'],row['test']))
        entries.update(row.get('related', []))
    for p in entries:
        if inventory is not None:
            require(p in inventory, 'unlisted or mismatched path: '+p)
            continue
        checked(ROOT,p)
        directory=ROOT
        for seg in rel(p).split('/'):
            if directory not in names:
                names[directory]={f.name for f in directory.iterdir()}
            require(seg in names[directory],'path case mismatch: '+p)
            directory=directory/seg


def impact(paths, cfg=CONFIG):
    dependencies, users = defaultdict(set), defaultdict(set)
    tests = {}
    def edge(file, source):
        dependencies[file].add(source)
        users[source].add(file)
    for t in cfg['tests'] + cfg['special']:
        tests[t['file']] = t['id']
        for item in t.get('inputs', []):
            edge(t['file'], item)
    for row in cfg['map']:
        edge(row['test'], row['file'])
        for item in row.get('related', []):
            edge(row['file'], item)

    def walk(graph, roots):
        seen, queue = set(roots), list(roots)
        while queue:
            for item in graph.get(queue.pop(), ()):
                if item not in seen:
                    seen.add(item)
                    queue.append(item)
        return seen

    lower={p.lower() for p in paths}
    variants=sorted(p for p in (users.keys() | tests.keys())-set(paths) if p.lower() in lower)
    affected = walk(users, paths)
    modules = sorted(tests[p] for p in affected if p in tests)
    covered = walk(dependencies, tests)
    unresolved = [p for p in paths if p not in covered
                  and p not in ('scripts/manifest.json', 'AGENTS.md', 'README.md')
                  and not (p.startswith('docs/') and p.endswith('.md'))]
    return dict(paths=paths, caseVariants=variants, modules=modules, inputs=sorted(walk(dependencies,paths)-set(paths)),
                consumers=sorted(affected-set(paths)), unresolved=unresolved, dynamic='unconfirmed')

def require_coverage(paths, verified, previous=None):
    validate_paths()
    required = impact(paths)
    require(not required['unresolved'], 'register map or inputs for '+', '.join(required['unresolved']))
    modules = set(required['modules'])
    if previous:
        modules.update(impact(paths, previous)['modules'])
    require(modules or not paths, 'no mapped test for changed files; check scope')
    require(not (modules-verified), 'missing affected tests: '+', '.join(sorted(modules-verified)))

def business_tests():
    ids = CONFIG.get('business', [])
    require(isinstance(ids,list) and len(set(ids))==len(ids),'expected unique business test ids')
    suites = {t['id']: t['file'] for t in CONFIG['tests'] + CONFIG['special']}
    for name in ids:
        require(name in suites and name not in ('demo','guard','roundtrip') and
                suites[name] not in ('test/test_demo.py','test/test_repo_guard.py','test/journey.py'),
                'register a non-example business test')
    return ids

def query(p):
    return impact([rel(p)])
