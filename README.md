# Project Lifecycle

**简体中文** · [English](README.en.md)　[![CI](https://github.com/ZDS36/project-lifecycle-skill/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/ZDS36/project-lifecycle-skill/actions/workflows/check.yml) · [Apache-2.0](LICENSE)

**只记一个名字 `$project-lifecycle`。** 在 Codex 中点名它，再用自己的话说想做什么。1.4.1 会根据目标和项目状态选择处理方式，原来的六个子命令继续可用。

~~~text
$project-lifecycle 我想做个记账本，双击就能打开，没网也能用。先帮我把空文件夹准备好，功能以后再做。
~~~

不用指定编程语言。说清楚打算在哪里使用、想要什么结果就行。已有项目也可以从一句话开始。

~~~text
$project-lifecycle 我把这个工具发给朋友以后查不到价格了。先看看是不是漏了文件，只给建议。
~~~

[安装](#安装) · [直接说需求](#直接说需求) · [只输入名字](#只输入名字) · [第一次使用](#第一次使用) · [分级验收](#日常开发) · [终端命令](#命令行试用) · [贡献指南](CONTRIBUTING.md)

## 安装

支持 Codex。生成工具需要 **Node.js 22.18+**。可选模板有 Node.js、JavaScript、TypeScript、Python 和静态网站。其他技术栈由 Agent 按实际工具链适配。

<details>
<summary><strong>Windows · PowerShell</strong></summary>

~~~powershell
git clone https://github.com/ZDS36/project-lifecycle-skill.git
if ($LASTEXITCODE -ne 0) { throw '克隆未完成，请检查目标目录。' }
Set-Location -LiteralPath './project-lifecycle-skill' -ErrorAction Stop
$base = Join-Path $HOME '.agents/skills'
$target = Join-Path $base 'project-lifecycle'
if (Test-Path -LiteralPath $target) { throw '目标已存在，请先对比版本。' }
[IO.Directory]::CreateDirectory($base) | Out-Null
Copy-Item -LiteralPath './project-lifecycle' -Destination $target -Recurse
~~~

</details>

<details>
<summary><strong>macOS / Linux · Bash</strong></summary>

~~~bash
git clone https://github.com/ZDS36/project-lifecycle-skill.git &&
cd project-lifecycle-skill &&
mkdir -p "$HOME/.agents/skills" &&
mkdir "$HOME/.agents/skills/project-lifecycle" &&
cp -R project-lifecycle/. "$HOME/.agents/skills/project-lifecycle/"
~~~

</details>

也可下载 ZIP，把 [project-lifecycle/](project-lifecycle/) 子目录复制到 `~/.agents/skills/`。已有同名安装时先备份并对比定制，避免直接覆盖。安装后应能找到 `~/.agents/skills/project-lifecycle/SKILL.md`。

在**目标项目**打开 Codex 新会话，选择 **Project Lifecycle** 或输入 `$project-lifecycle`。以下示例发到 Codex 对话框。

## 直接说需求

| 你发给 Codex 的话 | 选择的工作流程 |
| --- | --- |
| `$project-lifecycle 在空文件夹建一个静态网站，先搭骨架。` | 初始化项目 |
| `$project-lifecycle 帮旧仓库接入这套工程规范，保留现有 CI。` | 接管已有项目 |
| `$project-lifecycle 修复导出少一行的问题，补上回归测试。` | 开发与修复 |
| `$project-lifecycle 找出最值得改的地方，只给建议。` | 只读体检 |
| `$project-lifecycle 把已接管的工程同步到新版模板，先只预览差异。` | 模板升级预览，不写入 |
| `$project-lifecycle 全面检查并优化当前项目，先处理一处重复逻辑。` | 主动维护，验证行为保持一致 |

“升级 Vue 依赖”属于开发任务，“升级工程模板”走模板迁移。目标明确时直接选择流程。只说“升级一下框架”且上下文无法确定对象时，AI 会给出符合当前项目的选项。例如，已接管的 Vue 项目可能会看到以下选择。

1. 只预览新版工程模板的差异，不改文件。
2. 升级 Vue 依赖并修复兼容问题，会改文件。

回复编号即可，之前的只读限制仍然有效。无人值守或要求不提问时，AI 继续完成范围明确的部分，在结果中列出待定项，保留有歧义的文件不动。选择模式不授予发布权限。

## 只输入名字

~~~text
$project-lifecycle
~~~

AI 先只读判断当前目录，给一两个下一步建议。空目录会提示如何开始，已有代码会建议先体检，已接管的项目可对比本地模板版本。无法读取或锁记录异常时会说明限制。单独调用不会创建文件、接管或迁移，也不会主动联网查版本。

<details>
<summary>已经习惯旧命令？六种写法仍可用</summary>

| 原命令 | 适用场景 |
| --- | --- |
| `$project-lifecycle init` | 新建工程 |
| `$project-lifecycle adopt` | 接管旧工程 |
| `$project-lifecycle develop` | 开发功能或修复缺陷 |
| `$project-lifecycle audit` | 只读检查，不能顺带修复 |
| `$project-lifecycle upgrade` | 迁移受管模板 |
| `$project-lifecycle evolve` | 独立维护 |

把任务写在命令后即可。显式命令保留所选流程，仍受“只预览”“不要改文件”等限制。命令与项目状态不匹配时先澄清。

</details>

## 第一次使用

**从空目录开始**时，告诉它你想做什么、在哪里使用和有什么限制。以下示例可直接复制。

~~~text
$project-lifecycle 我想做一个家庭相册，电脑上用浏览器打开，离线也能看。
先在空目录做好开发准备，用假照片试一下，不要上传或发布。
告诉我做好了什么，以后从哪儿继续。
~~~

**接管已有项目**时，先让 AI 只读确认现有启动方式、测试和安全限制。准备修改后再明确要求接管。生成工具按文件比较差异，旧项目里的自定义测试、动态加载和构建资源需要逐项登记。示例测试通过只说明骨架可运行。详见[接管和升级流程](project-lifecycle/references/bootstrap.md)。

完成初始化或接管后，在目标项目里可从这几处开始。

| 要找什么 | 项目内的位置 |
| --- | --- |
| 新会话必须遵守的规则 | `AGENTS.md` |
| 功能对应的代码、关联文件与测试 | `docs/MAP.md`，大项目按需进入 `docs/ai/modules/` |
| 启动、单测、完整验收和备份命令 | 项目 `README.md` 的「离线验收」章节 |
| 模块职责和兼容约定 | `docs/CONTRACTS.md` |
| 源码范围、排除规则和测试登记 | `scripts/manifest.json` |

## 日常开发

全局 Skill 只在点名或选中时调用。项目已有本地规则和脚本后，普通修改可以直接说「把保存按钮的文案改成保存草稿，检查相关断言」。需要完整管理本次变更时再点名 Skill 并描述任务。仅咨询语法或讨论方案时无需初始化项目。

### 怎样减少重复工作

例如修复账单漏行时，先找现有导出函数和调用方，补上能复现漏行的测试，再修复共同根因。无需另写一套导出器。内容和条件没变时复用已核实的信息，长日志只回显关键证据，保留风险和未验证项。

可以充分探索和比较方案，证据不足就扩大检查。节省用量不限制思考或探索，也不改变验收要求。无需安装 Ponytail。实际 Token 用量随任务和缓存而变。更新全局 Skill 即可使用新版[开发指南](project-lifecycle/references/develop.md)。已有项目的 `AGENTS.md` 需另行预览并确认模板升级，该文件有定制冲突时会暂停升级。

### 验收等级

1.4.1 加入[功能完整性复核](project-lifecycle/references/acceptance.md#功能完整性)。例如重构前就已丢失的导出入口，可通过对照稳定版、改前工作区和交付候选发现。复审时区分授权调整、历史缺失和本次退化，按影响决定是否放行。脚本不会自动判定或恢复旧功能。

改动按实际影响判级。一行账号隔离逻辑也会触发最高等级。

| 等级 | 典型改动 | 最低验收要求 |
| --- | --- | --- |
| L0 | 文案、格式 | 主 Agent 核对内容与引用 |
| L1 | 局部功能或缺陷修复 | 主 Agent 运行相关模块测试 |
| L2 | 跨模块行为、公共接口、重大升级 | 至少 2 位独立审查者，执行基础检查和相关集成验证 |
| L3 | 权限、数据隔离、备份恢复、正式发布 | 至少 3 位独立审查者，最终版本完整验证和专项检查 |

- **复核不足**时只能保留待复审候选。脚本核对证据结构与摘要，审查人身份和实际覆盖由主审确认。调用 Skill 不会自动授权推送或发布。详见[验收规则](project-lifecycle/references/acceptance.md)。
- **周期维护**按完成的工作批次计数。通常每 5 批筛查一次，有风险时缩短到 3 批，连续两轮稳定后延长到 10 批。没有后台定时器。无关改进只给建议，另开维护任务时明确要求[主动优化](project-lifecycle/references/evolve.md)。
- **备份和隐私**默认在项目外的 `../_archives/<项目名>` 保存快照和证据，可用 `PROJECT_ARCHIVE_ROOT` 改位置。默认不自动清理。敏感信息检查存在漏检可能，公开前请复核导出内容。详见[导航与备份](project-lifecycle/references/develop.md)。

## 1.3.0 怎样避免漏测和漏文件

| 你可以直接说 | Skill 会怎么做 |
| --- | --- |
| “账单总少最后一笔，帮我修好再试一次。” | 根据改动反查受影响的测试。只跑无关护栏无法完成这次修复的验收。 |
| “旧工具也帮我管起来，原来的东西别丢。” | 有限查看子目录和配置文件名，遇到混合项目先定位应用。保留已有说明，按需合入验收章节。 |
| “把它拷到新文件夹里，看看价格查询还能不能用。” | 核实运行资源，给真实入口加测试，在原目录和全新源码副本分别验证，报告两次结果。 |

旧项目需先让 AI 登记实际用到的数据文件和业务测试。只有示例通过时，只能确认工程骨架可用。未登记的数据资源、额外文档和页面会阻止导出，即使位于源码文件夹也要逐文件确认。生成的导航页和标准文档按内置规则处理。请人工核对源码和文档里的私有内容。副本复验只传入必要的系统和工具环境，避免借用原工程的配置。动态加载、二进制资源和发行包仍要按实际使用方式检查。

<details>
<summary>维护者可展开查看新增的验收入口</summary>

在已升级项目中按项目 README 使用以下功能。旧命令继续可用。

- 用 `impact 文件路径` 查已登记的依赖、消费者和模块。`status` 给出未签字的 `reviewDraft`。同批次多个相关单测的运行编号可用逗号连接。用例数量不符时查看 `countChanges`，核实前不降低预期。
- 在 `scripts/manifest.json` 的 `map[].related` 登记直接依赖，在测试的 `inputs` 补充数据文件。运行必需文件应同时纳入 `source`、`release`、`runtimeRequired`。只在源码中使用的资源可用 `sourceOnly` 明确标记。
- 将真正验证业务行为的 `tests` 或 `special` 编号填入 `business`。`verify` 标明 `framework` 或 `registered`。`verify-export 新目录` 在可信项目中依次验证原件和新导出的源码副本。`export-clean` 仍仅复制与核对文件。
- 自动识别最多查看四层子目录和 1600 项。混合或不确定时选定目标应用再接入。资源候选只显示前 24 条，需核实实际依赖。

</details>

## 命令行试用

自然语言由 Codex 理解。终端脚本仍使用原有的确定性参数。在本仓库根目录执行以下命令。请选用未被占用的示例目录。第一条只预览，第二条才写入。

~~~sh
node project-lifecycle/scripts/manage.mjs init ../sample node
node project-lifecycle/scripts/manage.mjs init ../sample node --apply
cd ../sample
node scripts/lifecycle.mjs verify
node scripts/lifecycle.mjs export-clean ../sample-clean
~~~

模板名可选 `node`、`js`、`ts`、`python` 或 `web`。生成后，项目脚本可以脱离全局 Skill 运行。Python 项目使用 Python 3.10+ 和 `python -B scripts/lifecycle.py verify`。TypeScript 检查需预装编译器，可将 `PL_TSC` 指向本机 `tsc.js`。静态网站示例可直接双击 index.html 离线使用，也可启动本地预览。

只在可信项目中运行已检查的脚本。测试入口提供临时目录与回环参数，实际离线隔离还取决于测试代码和运行环境。导出默认拒绝链接、非 UTF-8 文件及清单外源码，二进制资源需要单独设计规则。

成功时，`verify` 的 JSON 输出应包含 `"status":"pass"` 和 `"passed":3`。导出结果提供文件数和内容摘要。需要查看命令列表时，用 `node scripts/lifecycle.mjs --help`。退出码 1 表示验证失败或待复审，2 表示执行被阻断。

## 维护与反馈

- [验证与贡献](CONTRIBUTING.md) · [意图识别测试](test/README.md) · [提交问题](https://github.com/ZDS36/project-lifecycle-skill/issues/new/choose)
- 从旧版升级时先备份本地 Skill，再对比并更新整个技能目录。运行 `node project-lifecycle/scripts/manage.mjs --help` 查看当前生成器版本。更新全局 Skill 后可以直接用自然语言，已有项目无需迁移。需要同步工程模板时再请求预览，参见[迁移规则](project-lifecycle/references/bootstrap.md)。

## 许可证

Copyright 2026 [ZDS36](https://github.com/ZDS36)

本仓库采用 [Apache License 2.0](LICENSE)，允许使用、修改、商用和再分发。分发修改版时，请附上许可证副本，在修改过的文件中显著注明已作修改，并按第 4 条保留适用的版权、署名及 [NOTICE](NOTICE) 声明。

修改说明示例，可根据文件格式写成注释。

~~~text
Modified by example-team — updated the Python test runner.
~~~

初始化工具会为新项目生成私有许可占位，项目作者自行选择业务代码的许可。分发包含本仓库代码的内容时，仍应遵守相应许可条款。

1.4.0 按项目复用 SHA-256 内容，默认最近 10 个有效普通批次，最近完整基线、固定版本、未解决失败及旧归档受保护。用项目运行器的 `space`、`cleanup` 只读查询，`restore` 仅恢复到全新外部目录。手动模式不会自动释放空间。可选用 `node project-lifecycle/scripts/manage.mjs register TARGET` 登记绝对路径，`space --all` 查询已登记项目，或 `space TARGET1 TARGET2` 直接查询。索引默认放用户目录的 `.project-lifecycle/projects`，可用 `PL_PROJECTS` 指定。
