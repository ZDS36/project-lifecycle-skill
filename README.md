# project-lifecycle

把项目的工程规则留在仓库里。新会话按功能定位代码，小改只跑相关测试，大改按风险安排独立审查。全局 Codex Skill 仅在点名时加载。

**首版适用范围**　Node.js、JavaScript、TypeScript、Python 和静态网站。其他技术栈由 Agent 复用已有工具链，逐项标明覆盖范围。

## 安装

复制本仓库的 [project-lifecycle/](project-lifecycle/) 整个目录到用户技能目录，保留同名文件夹。已有同名版本时先保留原件并比较改动。以下 PowerShell 命令在本仓库根目录执行。

~~~powershell
$base = Join-Path $HOME '.agents/skills'
$target = Join-Path $base 'project-lifecycle'
if (Test-Path -LiteralPath $target) { throw '目标已存在，请先对比版本。' }
[IO.Directory]::CreateDirectory($base) | Out-Null
Copy-Item -LiteralPath './project-lifecycle' -Destination $target -Recurse
~~~

在新会话中选中技能，或输入下列提示。日常工作不必反复点名。

| 你输入 | 预期行为 |
| --- | --- |
| `$project-lifecycle init` 在空目录初始化 Python 项目 | 预览并生成可独立运行的工程，跑示例测试和导出演练 |
| `$project-lifecycle adopt` 检查并接管旧项目 | 先备份和记录存量，再补齐无冲突的规则 |
| `$project-lifecycle develop` 修复导出漏行 | 按风险追到相关模块、回归和独立复核 |
| `$project-lifecycle audit` | 只读体检，列出证据和未覆盖项 |
| `$project-lifecycle upgrade` | 对比受管模板，保留定制，重大冲突暂停 |
| `$project-lifecycle evolve` | 独立维护一个热点，重大架构变化先确认 |

## 先试一个空项目

全局生成工具使用 Node.js 22.18+。前两条命令分别预览和写入。换成尚未使用的目录。支持 node、js、ts、web 和 python。

~~~sh
node project-lifecycle/scripts/manage.mjs init ../sample node
node project-lifecycle/scripts/manage.mjs init ../sample node --apply
cd ../sample
node scripts/lifecycle.mjs verify
node scripts/lifecycle.mjs export-clean ../sample-clean
~~~

生成后的项目不依赖全局 Skill。Python 3.10+ 使用 `python -B scripts/lifecycle.py`。TypeScript 检查需要预装编译器，可将 PL_TSC 指向本机 tsc.js。静态网页无需应用构建步骤。具体命令和证据格式见生成项目的 README。

## 使用边界

- [导航与备份](project-lifecycle/references/develop.md)　AGENTS.md 指向短地图。项目扩大后按模块读细节，默认跳过历史和长日志。交接文档只在明确要求时生成。
- [验收](project-lifecycle/references/acceptance.md)　L0、L1 由主 Agent 自验，L2 至少 2 人、L3 至少 3 人独立审核。审查身份和业务结论须人工或由主 Agent 核对。命令行验证证据结构与内容一致性，不能鉴定审查人身份。
- [自迭代](project-lifecycle/references/evolve.md)　已有批次驱动 3/5/10 周期。没有信号不唤醒 AI。当前任务内可自主改善等价低风险实现，其他事项只提示。没有后台定时器。
- [接管与迁移](project-lifecycle/references/bootstrap.md)　在隔离副本验证。生成工具只负责文件级比较，不自动改写旧业务、安装依赖或理解任意框架。已有测试、动态加载、构建资源和业务入口需要按实际契约登记。只有必要时才创建专属用户路径技能。
- 归档采用项目外的不可覆盖目录快照，保留证据。默认不清理。仅处理可信的本地工程，工作区和归档目录由当前用户控制。摘要可检测漂移，不能抵抗同时伪造数据和记录。清单与内容检查不能保证发现所有敏感数据，发出前仍需人工复核。默认拒绝链接、非 UTF-8 及未列入范围的源码。二进制资源需先设计单独的安全规则。
- 测试脚本提供独立工作目录与回环环境参数，离线约束由测试实现与执行环境共同保证。不要运行未检查的第三方项目脚本。CI 环境准备与离线检查分开。项目模板中的 LICENSE 为私有占位。

## 验证本仓库

使用 Node.js 24、Python 3.12 和可用的 TypeScript 编译器。下列命令用隔离目录执行两套原生实现，保留各进程的退出码与证据。归档目录不能位于被测项目内。

~~~sh
node test/acceptance.mjs
~~~

可用 PL_PYTHON 选择解释器、PL_TSC 指定编译器、PL_ACCEPTANCE 指定已存在的外部证据目录。网页实测还需本地 Playwright 与 Chromium 或 Edge，PL_BROWSER 可指定浏览器路径。使用 `node test/web.mjs "上一步的证据目录/source web" "新的外部证据目录"`。详见 [验收说明](test/README.md)。

本项目未指定公开许可。提交或发布始终需要单独授权。
