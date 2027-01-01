import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const assets = fileURLToPath(new URL('../assets/', import.meta.url))
export const VERSION = '1.4.1'
const stacks = ['node', 'js', 'ts', 'python', 'web']
function validSegment(part) {
  return (
    part.length > 0 &&
    part.length <= 255 &&
    !/[. ]$|[<>:"\\|?*\x00-\x1f]/.test(part) &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(part)
  )
}
export function validProjectName(name) {
  return typeof name === 'string' && /^[\p{L}\p{N} _.-]{1,90}$/u.test(name) && validSegment(name)
}
// Both read-only guidance and migration must reject the same malformed lock.
export function validLock(lock) {
  if (!lock || lock.format !== 1 || !stacks.includes(lock.stack) || !validProjectName(lock.name))
    return false
  if (
    typeof lock.version !== 'string' ||
    !/^(?:0|[1-9]\d{0,7})(?:\.(?:0|[1-9]\d{0,7})){2}$/.test(lock.version)
  )
    return false
  const base = lock.base
  if (
    !base ||
    typeof base !== 'object' ||
    Array.isArray(base) ||
    !Object.hasOwn(base, 'scripts/manifest.json') ||
    !Object.hasOwn(base, 'AGENTS.md') ||
    !Object.hasOwn(base, lock.stack === 'python' ? 'scripts/lifecycle.py' : 'scripts/lifecycle.mjs')
  )
    return false
  return Object.entries(base).every(
    ([key, hash]) =>
      key.split('/').every(validSegment) && typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash),
  )
}
const ignored = [
  '.env*',
  '.npmrc',
  '.ssh',
  '.venv',
  'node_modules',
  '__pycache__',
  '*.pyc',
  '*.log',
  '*.db',
  '*.sqlite*',
  '*.bak',
  '*.key',
  '*.pem',
  '*.pfx',
  'logs',
  'runtime',
  'backups',
  '_archives',
  'coverage',
  'dist',
  'build',
  '.cache',
  'tmp',
  'credentials*',
  'secrets*',
  'accounts.json',
  'sessions.json',
  'cookies.json',
  '*.zip',
  '.DS_Store',
  '*.tsbuildinfo',
]
function doc(s) {
  return s.trim() + '\n'
}
function jsTest(body) {
  return "import test from 'node:test'\nimport assert from 'node:assert/strict'\n" + doc(body)
}
function pyTest(body) {
  return 'import unittest\n' + doc(body)
}
export function templates(stack, name) {
  if (!stacks.includes(stack)) throw Error('expected node | js | ts | python | web')
  const py = stack === 'python',
    ts = stack === 'ts',
    web = stack === 'web'
  const ext = py ? 'py' : 'mjs',
    cmd = py ? 'python -B scripts/lifecycle.py' : 'node scripts/lifecycle.mjs'
  const demo = 'src/demo.' + (ts ? 'ts' : ext)
  const test = py ? 'test/test_demo.py' : 'test/demo.test.mjs'
  const guard = py ? 'test/test_repo_guard.py' : 'test/repo-guard.test.mjs'
  const integration = py ? 'test/journey.py' : 'test/journey.mjs'
  const webInputs = ['src/greeting.js', 'index.html']
  const files = {}
  const add = (p, s) => {
    files[p] = doc(s)
  }
  const folder = path.join(assets, py ? 'python' : 'js')
  // Keep the project usable without the installed skill. Share one self-contained section.
  const integrity = fs.readFileSync(new URL('../references/acceptance.md', import.meta.url), 'utf8')
    .replaceAll('\r\n', '\n')
    .split(/(?=^## )/m)
    .find((part) => part.startsWith('## 功能完整性\n'))
  if (!integrity?.includes('\n- ')) throw Error('missing functional review guidance')
  for (const file of fs.readdirSync(folder))
    if (file.endsWith('.' + ext))
      files['scripts/' + file] = fs.readFileSync(path.join(folder, file), 'utf8')
  add(
    'AGENTS.md',
    `
# 基线
${name} · ${stack} · 模板 ${VERSION}。仅按明确要求写交接。
# 安全
离线验证限虚构数据、独立临时目录、随机回环端口。禁止真实账号、生产服务、密钥外发及未授权发布。一次性文件放项目外批次临时区，保留失败和引用证据。
归档默认手动清理。仅在全局、项目与本次授权均允许时按核验清单处理受管文件。禁止绕过删除限制。
# 验收
写前按 [README](README.md#离线验收) 建批备份。L0 文案自查，L1 局部由主 Agent 定向验收。
跨模块行为或重大重构 L2 至少 2 位独立只读子 Agent。权限、隔离、关键并发与状态转换、恢复、不可逆迁移或正式发布 L3 至少 3 位。按最高风险升档，先补拍快照。审查不足只能待复审。
重构、迁移、全面优化、兼容或功能调整、疑似退化及发布或完整交付前，按[功能完整性](docs/CONTRACTS.md#功能完整性)判断历史对照范围。
# 开发
先查[地图](docs/MAP.md)，按需读[契约](docs/CONTRACTS.md)和测试，约 200 行一段。略过无关内容和长日志，缺证据就扩查。
充分探索，优先复用，精简改动和输出，保留功能、证据与验收。用本地脚本，不主动加载全局技能。按批筛查，无关改进只给建议。
`,
  )
  add(
    'docs/CONTRACTS.md',
    `
# 模块契约
按主题原地维护职责、稳定接口、数据归属、并发约束、失败语义及验证路径。验收命令见 [README](../README.md#离线验收)。
## 示例
greet 接收名称并返回问候语。改动返回格式需要复核调用方和展示断言。
## 维护与审查
修改规则先核对旧规则、新规则和影响。优先纯函数与依赖注入，缺陷先复现。按模块组织测试，禁止截取源码后动态执行。源码 600 行、逻辑行 400 字符为建议，偏离需给依据。
L2 分查需求回归和异常边界，L3 加查交付可信度。至少一人主动找反例，首轮不共享结论。按最终版本核对证据，不能用不同版本的局部结果拼接通过。
周期仅对有效工作批次计数，正常 5、连续两次稳定 10、风险 3。低风险自动优化须与当前目标直接相关且能验证行为不变。
${integrity.trimEnd()}
`,
  )
  add(
    'docs/HISTORY.md',
    '# 演进记录\n\n| 版本 | 变化 |\n| --- | --- |\n| ' + VERSION + ' | 初始化工程设施 |',
  )
  add(
    'docs/MAP.md',
    '# 项目导航\n\n先按主题定位。涉及共享状态时反查消费者与动态事件。\n\n<!-- lifecycle:map -->\n- 示例 → ' +
      demo +
      ':1 #greet → ' +
      test +
      (web ? ' → ' + webInputs.join(', ') : '') +
      '\n<!-- /lifecycle:map -->',
  )
  add(
    'README.md',
    `
# ${name}

${stack} 工程。示例不连接外部服务。配置格式见 config.example.json，本机值不要写入源码。
环境为 ${py ? 'Python 3.10+' : 'Node.js 22.18+，示例使用原生 ESM'}${ts ? '，TypeScript 编译器预装于 node_modules 或由 PL_TSC 指定 tsc.js' : ''}。
启动示例 ${web ? '双击 index.html 可离线使用，也可运行 node scripts/preview.mjs（随机回环地址，按 Ctrl+C 停止）' : py ? 'python -B -c "from src.demo import greet; print(greet(\'Ada\'))"' : 'node --input-type=module -e "import {greet} from \'./' + demo + "';console.log(greet('Ada'))\""}。

## 离线验收
以下从项目根目录执行，脚本不安装依赖。测试只依赖本地环境。全量验证已含基础检查，勿串行重复运行。
~~~sh
${cmd} --help
${cmd} unit demo
${cmd} check
${cmd} verify
${cmd} audit
${cmd} sync-map --check
${cmd} sync-map
${cmd} refs greet
${cmd} impact ${demo}
${cmd} screen
~~~
命令成功返回 0，测试失败或待复审返回 1，参数错误或检查被阻断返回 2。sync-map 不带参数会写入地图，仅检查时加 --check。
变更前选一种备份。L0/L1 首次写入每个文件前保存原件，新增路径也登记。L2/L3 直接全量。归档默认位于 ../_archives/项目名，可设置 PROJECT_ARCHIVE_ROOT。同目标未交付时复用批次。普通改动默认留最近 10 批，不按时间过期。
~~~sh
${cmd} before L1 work ${demo}
${cmd} extend BATCH_ID ${test}
${cmd} unit demo BATCH_ID
~~~
升档用 ${cmd} escalate BATCH_ID L3 补拍并沿用编号。直接从高风险起步才运行下一条 before。
~~~sh
${cmd} before L3 work
${cmd} status BATCH_ID
${cmd} verify BATCH_ID
${cmd} after BATCH_ID RUN_ID REVIEW_JSON
${cmd} export-clean ../clean-source
${cmd} export-clean ../runtime-package release
${cmd} check-git
~~~
将 BATCH_ID 和 RUN_ID 换为本次输出。status 提供未批准的 reviewDraft 和 L1 影响范围，保存到项目外，经真实复核再填写。多个相关单测的 RUN_ID 可用英文逗号连写，无空格。批次类别 work、format、maintenance。L0 的 RUN_ID 用短横线。
REVIEW_JSON 为项目外的人工或独立审查记录路径。按 status 返回的 id、digest 填入同名字段，L0/L1 加 passed 布尔值和 summary 字符串。
L2/L3 加 blockers 数量、specialistsPassed 布尔值和 reviews 数组。每项为 reviewer、scope、digest、evidence 和 status，状态 pass 表示该人已通过。脚本只核验结构与摘要，真实身份与证据由主审核实。不能伪造审查。
按[功能完整性](docs/CONTRACTS.md#功能完整性)复核时，结论并入 summary 或 reviews 的 evidence，阻断项计入 blockers。
可选的 signals 数组记录有证据的 regression、architecture、slow-tests、drift、budget、open-issues、performance。用 unknown 标明趋势数据不全。当前任务范围外的建议留给显式维护。脚本只在有效工作批次到期时返回新筛查结果。
每个测试入口登记唯一 id、文件与预期断言用例数 count。模块测试的额外依赖在 inputs 登记；运行器还会绑定地图关联文件、测试文件和脚本。动态依赖不明时扩大验证范围，不能只看单测的摘要。
当 status 为 pending 时只能本地补验。任何失败或受阻都不能宣称全通过。门槛和用例数按 scripts/manifest.json 维护，新增测试要同步登记。
## 归档（沿用上面的运行器前缀）
- 明确放弃任务且已停工时用 cancel BATCH_ID。仅关闭该批次，保留改动，固定原件和证据，不计通过。暂停或关机无需取消。
- status --open 查未完成编号。scratch BATCH_ID 分配独立目录，有后台占用时在该工作或测试步骤目录留 .pl-active，未退出不授权处理。停用后 done BATCH_ID 目录末段 登记一次性文件。正式回归放 test。审查 JSON 可用 attachments 数组列出批次内 scratch/ 或归档内 runs/ 相对文件路径，resolved 列已核实解决的失败运行编号。pin 为 true 时同时保存验收后内容（局部批次仅记录登记路径），正式发布 release 必须 L3。pin BATCH_ID 只固定已存的恢复点。
- space 查大小（字节）与去重。cleanup 只预览，archive.keep 可改数量。归档、保护与证据保留，清理只涉及已封存且不再引用的内容及成功任务登记的临时文件。未完成、失败、异常和未知文件保留。
- 默认手动。全局、项目规则与授权均允许时才可同时设置清单 archive.cleanup 和当次 PL_CLEANUP 为 confirm 或 auto。confirm 须出示清单获准后 cleanup apply PLAN，双 auto 才可在 after 自动处理。手动模式须明确同意放弃对应恢复点和隔离文件后才用 cleanup prepare PLAN，仅按其返回的独立目录内新路径手动处理，禁止照预览原路径删除。不得绕过删除限制。
- restore BATCH_ID 全新外部目录 默认恢复改前或升档补拍，--original 取逐文件原件，--after 取完整终版。新增路径只列出。已轮换仅保留历史。中断锁须先核对进程与记录，不自动解锁。
## 验证业务功能与导出
维护 scripts/manifest.json。map 中的 related 列出该文件直接依赖的项目相对路径，tests 的 inputs 可补充数据和模块。impact 查询登记的正反向关系，动态加载另查。L1 改动需覆盖所有相关模块。未登记先补图，涉及专项或跨模块行为按风险升级。countChanges 列出模块、预期和观察到的用例数量，核实新增或漏测后再调整。
将真实入口测试登记到 tests 或 special，把对应 id 加入 business。verify 的 coverage 为 framework 时只有工程验收，registered 表示执行了声明的业务检查，仍需审查断言。业务资源同时登记 source、release 和 runtimeRequired。仅源码需要的配置可列在 sourceOnly，不能用它豁免必需文件。数据资源即使在源码文件夹下也要逐文件核准。私人文件加入排除规则和 .gitignore，不能只信任文件夹。副本复验仅保留基本系统与工具环境。
以下命令仅在已审查的可信项目、有真实业务测试且目标不存在时运行，会依次验证当前项目、导出源码、在副本中复验并对照摘要。普通 export-clean 只复制与核对文件。发行包另验实际启动路径。
~~~sh
${cmd} verify-export ../checked-source
~~~
## 未来上传 GitHub
1. 确认许可、脱敏清单、CI 和所有必要审查。
2. 导出全新源码目录，复验并人工检查内容。
3. 获授权后在纯净目录建仓、核对跟踪范围，提交并推送指定仓库。
`,
  )
  add(
    'LICENSE',
    'Private project. No public license has been selected. Confirm terms before distribution.',
  )
  add('config.example.json', '{"host":"127.0.0.1","port":0,"mode":"offline"}')
  add('.gitignore', ignored.join('\n'))
  add(
    '.github/workflows/ci.yml',
    `name: local-check
on: [push, pull_request]
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-${py ? 'python@v5' : 'node@v4'}
        with:
          ${py ? 'python' : 'node'}-version: '${py ? '3.12' : '24'}'
${
  ts
    ? `      - name: Provision TypeScript
        run: |
          npm install --ignore-scripts --no-audit --no-fund --prefix "$RUNNER_TEMP/ts" typescript@5.9.3
          echo "PL_TSC=$RUNNER_TEMP/ts/node_modules/typescript/lib/tsc.js" >> "$GITHUB_ENV"
`
    : ''
}      - run: ${cmd} check`,
  )
  add(
    demo,
    py
      ? 'def greet(name):\n    return "Hello, " + name'
      : web
        ? "export function greet(name){return globalThis.projectGreeting(name)}\nimport './greeting.js'"
        : 'export function greet(name' + (ts ? ': string' : '') + '){ return "Hello, " + name }',
  )
  if (ts)
    add(
      'tsconfig.json',
      '{"compilerOptions":{"strict":true,"target":"ES2022","module":"ESNext","rootDir":".","noEmit":true,"skipLibCheck":true,"types":[]},"include":["src/**/*.ts"]}',
    )
  // Classic script works over file:// and is shared by the ESM test entry.
  if (web)
    add('src/greeting.js', 'globalThis.projectGreeting = function (name) { return "Hello, " + name }')
  if (web)
    add(
      'scripts/preview.mjs',
      `import http from 'node:http'
import fs from 'node:fs'
const server=http.createServer((req,res)=>{
  if(!['/','/src/demo.mjs','/src/greeting.js'].includes(req.url)){res.writeHead(404);res.end();return}
  res.setHeader('Content-Type',req.url==='/'?'text/html':'text/javascript')
  res.end(fs.readFileSync(new URL('..'+(req.url==='/'?'/index.html':req.url),import.meta.url)))
})
server.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1'+':'+server.address().port))`,
    )
  if (web)
    add(
      'index.html',
      '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Local demo</title><button>Greet</button><output></output><script src="./src/greeting.js"></script><script>document.querySelector("button").onclick=()=>document.querySelector("output").textContent=globalThis.projectGreeting("Ada")</script></html>',
    )
  if (py) {
    add('test/__init__.py', '# Isolate local tests.')
    add('src/__init__.py', '# Local sources.')
    add(
      test,
      pyTest(
        'from src.demo import greet\nclass Demo(unittest.TestCase):\n    def test_name(self):\n        self.assertEqual(greet("Ada"),"Hello, Ada")',
      ),
    )
    add(
      guard,
      pyTest(
        'import sys\nsys.path.insert(0,"scripts")\nfrom navigation import guard\nclass Guard(unittest.TestCase):\n    def test_contract(self):\n        self.assertGreater(guard()["entries"],0)',
      ),
    )
    add(
      integration,
      pyTest(
        'import os\nfrom pathlib import Path\nfrom src.demo import greet\nclass Journey(unittest.TestCase):\n    def test_roundtrip(self):\n        f=Path(os.environ["PL_TEMP"])/"example.txt"\n        f.write_text(greet("Ada"))\n        self.assertEqual(f.read_text(),"Hello, Ada")',
      ),
    )
  } else {
    const imp = "import {greet} from '../" + demo + "'\n"
    add(test, jsTest(imp + "test('name',()=>assert.equal(greet('Ada'),'Hello, Ada'))"))
    add(
      guard,
      jsTest(
        "import {guard} from '../scripts/navigation.mjs'\ntest('guard',()=>assert.ok(guard().entries>0))",
      ),
    )
    add(
      integration,
      jsTest(
        imp +
          "import fs from 'node:fs'\nimport path from 'node:path'\ntest('round trip',()=>{\n  const f=path.join(process.env.PL_TEMP,'example.txt')\n  fs.writeFileSync(f,greet('Ada'))\n  assert.equal(fs.readFileSync(f,'utf8'),'Hello, Ada')\n})",
      ),
    )
  }
  const release = [
    'src',
    'LICENSE',
    'config.example.json',
    'package.json',
    'package-lock.json',
    'pyproject.toml',
    'requirements.txt',
    ...(web ? ['index.html'] : []),
  ]
  const config = {
    version: VERSION,
    stack,
    source: [
      'package.json',
      'package-lock.json',
      'pyproject.toml',
      'requirements.txt',
      'pnpm-lock.yaml',
      'yarn.lock',
      'uv.lock',
      'src',
      'scripts',
      'test',
      'docs',
      '.github',
      '.gitignore',
      'AGENTS.md',
      'README.md',
      'LICENSE',
      'config.example.json',
      ...(ts ? ['tsconfig.json'] : []),
      ...(web ? ['index.html'] : []),
    ],
    required: [...Object.keys(files), 'scripts/manifest.json'],
    release,
    business: [],
    runtimeRequired: web ? webInputs : [],
    sourceOnly: [],
    releaseRequired: [demo, 'LICENSE', 'config.example.json', ...(web ? ['index.html'] : [])],
    exclude: ignored,
    domains: ['registry.npmjs.org'],
    timeoutMs: 30000,
    anchors: ['离线', '禁止', 'L2', 'L3', 'docs/MAP.md'],
    map: [{ file: demo, symbol: 'greet', test, topic: '示例', ...(web ? { related: webInputs } : {}) }],
    tests: [
      { id: 'demo', file: test, count: 1 },
      { id: 'guard', file: guard, count: 1 },
    ],
    special: [{ id: 'roundtrip', file: integration, count: 1 }],
  }
  add('scripts/manifest.json', JSON.stringify(config, null, 2))
  return files
}
