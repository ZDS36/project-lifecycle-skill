# Project Lifecycle

**简体中文** · [English](README.en.md)　[![CI](https://github.com/ZDS36/project-lifecycle-skill/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/ZDS36/project-lifecycle-skill/actions/workflows/check.yml) · [Apache-2.0](LICENSE)

**只记一个名字 `$project-lifecycle`。** 在 Codex 中点名它，再用自己的话说想做什么。1.2.0 会根据目标和项目状态选择处理方式，原来的六个子命令继续可用。

~~~text
$project-lifecycle 按刚才的方案把空目录搭成 Python 项目，先跑通离线测试。
~~~

已有项目也可以从一句话开始。

~~~text
$project-lifecycle 看看这个老项目的测试漏了什么，只给建议。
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

**从空目录开始**时，把环境、测试限制和希望得到的结果写在同一条消息里。以下示例可直接复制到 Codex 对话框。

~~~text
$project-lifecycle 在当前空目录创建 TypeScript 项目，保留私有许可占位。
测试只使用虚构数据和本机回环地址，不连接生产服务。
先建立工程骨架，跑通示例单测、类型检查和纯净导出复验。
告诉我下一步从哪里开始写业务代码。不要初始化 Git 或上传。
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

## 命令行试用

自然语言由 Codex 理解。终端脚本仍使用原有的确定性参数。在本仓库根目录执行以下命令。请选用未被占用的示例目录。第一条只预览，第二条才写入。

~~~sh
node project-lifecycle/scripts/manage.mjs init ../sample node
node project-lifecycle/scripts/manage.mjs init ../sample node --apply
cd ../sample
node scripts/lifecycle.mjs verify
node scripts/lifecycle.mjs export-clean ../sample-clean
~~~

模板名可选 `node`、`js`、`ts`、`python` 或 `web`。生成后，项目脚本可以脱离全局 Skill 运行。Python 项目使用 Python 3.10+ 和 `python -B scripts/lifecycle.py verify`。TypeScript 检查需预装编译器，可将 `PL_TSC` 指向本机 `tsc.js`。静态网站无需应用构建步骤。

只在可信项目中运行已检查的脚本。测试入口提供临时目录与回环参数，实际离线隔离还取决于测试代码和运行环境。导出默认拒绝链接、非 UTF-8 文件及清单外源码，二进制资源需要单独设计规则。

成功时，`verify` 的 JSON 输出应包含 `"status":"pass"` 和 `"passed":3`。导出结果提供文件数和内容摘要。需要查看命令列表时，用 `node scripts/lifecycle.mjs --help`。退出码 1 表示验证失败或待复审，2 表示执行被阻断。

## 维护与反馈

- [验证与贡献](CONTRIBUTING.md) · [意图识别测试](test/README.md) · [提交问题](https://github.com/ZDS36/project-lifecycle-skill/issues/new/choose)
- 从 1.1.0 升级时先备份本地 Skill，再对比并更新整个技能目录。运行 `node project-lifecycle/scripts/manage.mjs --help` 查看当前生成器版本。更新全局 Skill 后可以直接用自然语言，已有项目无需迁移。需要同步工程模板时再请求预览，参见[迁移规则](project-lifecycle/references/bootstrap.md)。

## 许可证

Copyright 2026 [ZDS36](https://github.com/ZDS36)

本仓库采用 [Apache License 2.0](LICENSE)，允许使用、修改、商用和再分发。分发修改版时，请附上许可证副本，在修改过的文件中显著注明已作修改，并按第 4 条保留适用的版权、署名及 [NOTICE](NOTICE) 声明。

修改说明示例，可根据文件格式写成注释。

~~~text
Modified by example-team — updated the Python test runner.
~~~

初始化工具会为新项目生成私有许可占位，项目作者自行选择业务代码的许可。分发包含本仓库代码的内容时，仍应遵守相应许可条款。
