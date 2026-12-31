# 参与贡献 · Contributing

欢迎用中文或英文[提交问题](https://github.com/ZDS36/project-lifecycle-skill/issues/new/choose)。请提供可复现的小样例、运行环境、期望结果和实际结果。请勿公开密钥、真实账号、私有代码、完整日志或本机路径。

Report a minimal reproduction, the environment and the expected and observed results. Keep private data and raw logs out of public issues and pull requests.

## 从哪里改 · Where to start

| 位置 / Path | 用途 / Purpose |
| --- | --- |
| [SKILL.md](project-lifecycle/SKILL.md) · [agents/openai.yaml](project-lifecycle/agents/openai.yaml) | 模式路由与显式调用 / Mode selection and explicit invocation |
| [references](project-lifecycle/references/) | 按需加载的工作流程 / On-demand guidance |
| [manage.mjs](project-lifecycle/scripts/manage.mjs) · [templates.mjs](project-lifecycle/scripts/templates.mjs) | 预览、接管与升级 / Generator and migration rules |
| [JS](project-lifecycle/assets/js/) · [Python](project-lifecycle/assets/python/) | 生成项目的原生工具 / Standalone project tools |
| [test](test/README.md) | 真实运行与故障注入 / Executable fixtures and negative tests |

## 本地验证 · Local checks

从本仓库根目录运行。推荐 Node.js 24 和 Python 3.12，Windows CI 还会检查 Node.js 22.18.0 和 Python 3.10。前两条命令只依赖 Node.js。第三条需要 Python 和 TypeScript 编译器。意图识别的[真实会话测试](test/README.md)按需单独运行。

Run from the repository root. The first two commands only need Node. The third needs Python and a TypeScript compiler. See the [live routing test](test/README.md) for an optional model evaluation. CI provisions TypeScript 5.9.3 outside the working tree before the offline runs.

~~~sh
node test/repository.mjs
node test/intents.mjs check
node test/acceptance.mjs
node test/coverage.mjs
node test/archive.mjs
~~~

| 环境变量 / Variable | 用途 / Purpose |
| --- | --- |
| `PL_PYTHON` | Python 解释器路径，默认 `python` / Python executable |
| `PL_TSC` | 指向已安装的 `typescript/lib/tsc.js` / Absolute path to the compiler entry point |
| `PL_ACCEPTANCE` | 项目外已存在的证据目录，优先沿用 PL_TEMP，否则使用系统临时目录 / Existing parent directory for isolated fixtures |
| `PL_BROWSER` | 可选的本机 Chromium 或 Edge 路径 / Optional browser executable |

网页改动还要运行浏览器测试。安装本地 Playwright 并准备 Chromium 或 Edge。将下列路径替换为验收输出的目录及一个新的证据目录。

For web changes, use local Playwright with Chromium or Edge. Replace the first placeholder with the evidence directory printed by the acceptance run and the second with a new path outside the repository.

~~~sh
node test/web.mjs "<evidence>/source web" "<new-evidence-directory>"
~~~

## 提交前 · Before submitting

- 先用能复现问题的反例，再验证正确用法。共享规则需覆盖两套运行器。 / Test the failing case and the intended behavior on both runtimes when applicable.
- 模板变更要验证已有项目、用户定制、重复升级。 / Check existing projects, customizations and repeated upgrades.
- 说明哪些检查通过、受阻或未运行。避免提交测试产物。 / List the checks you ran and any gaps. Keep fixtures and local archives outside the repository.
- README 面向使用者，工作流细节放入按需参考文件。 / Keep both user guides aligned. Put mode-specific details in the relevant reference.
