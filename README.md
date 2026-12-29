# Project Lifecycle

**简体中文** · [English](README.en.md)　[![CI](https://github.com/ZDS36/project-lifecycle-skill/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/ZDS36/project-lifecycle-skill/actions/workflows/check.yml) · [Apache-2.0](LICENSE)

一个按需调用的 Codex Skill，帮你回答三个问题。**从哪里读代码？改完要测什么？什么时候需要独立复核？**

新项目用 `init` 生成能直接运行的工程骨架。已有项目先用 `audit` 只读体检，再决定是否用 `adopt` 接入。接入后，导航和验收入口保存在项目里，普通工作无需反复加载全局 Skill。

[安装](#安装) · [六种用法](#什么时候用) · [第一次使用](#第一次使用) · [分级验收](#日常开发) · [命令行试用](#命令行试用) · [参与贡献](CONTRIBUTING.md)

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

在**目标项目**打开 Codex 新会话，选中 **Project Lifecycle** 或直接发送下面这条消息。

~~~text
$project-lifecycle audit 只读检查这个项目，告诉我从哪里启动、怎样验证，以及最值得先解决的一个问题。
~~~

## 什么时候用

以下提示发给 Codex。终端用户可直接看[命令行试用](#命令行试用)。

| 当前需求 | 直接发给 Codex 的提示 | 预期结果 |
| --- | --- | --- |
| 新项目还没有代码 | `$project-lifecycle init 在当前空目录初始化 Python 项目，只生成骨架并跑离线验收。` | 工程规则、地图、示例模块、测试和归档工具 |
| 刚接手别人的仓库 | `$project-lifecycle audit 只读检查测试入口和发布风险，列出最重要的三项发现，证据不足请说明。` | 返回问题、依据和未检查范围，不改文件 |
| 想让旧项目沿用这套流程 | `$project-lifecycle adopt 先备份，在隔离副本接入现有测试，保留我的 CI 和项目约定。` | 补齐缺项，遇到重大冲突先确认 |
| 修缺陷或加功能 | `$project-lifecycle develop 修复导出时漏掉最后一行的问题，先复现，再按影响范围验收。` | 定位关联模块、补回归、修复并报告验证结果 |
| 更新了 Skill，想同步旧工程 | `$project-lifecycle upgrade 先对比模板差异，保留自定义脚本，验证后再迁移。` | 比较原模板、现有内容和新模板，记录迁移结果 |
| 某个模块反复出错 | `$project-lifecycle evolve 检查导出模块近几次回归，只处理能验证行为不变的改进。` | 聚焦一个问题，重大架构调整先确认 |

## 第一次使用

**从空目录开始**时，把环境、测试限制和希望得到的结果写在同一条消息里。以下示例可直接复制到 Codex 对话框。

~~~text
$project-lifecycle init
在当前空目录创建 TypeScript 项目，保留私有许可占位。
测试只使用虚构数据和本机回环地址，不连接生产服务。
先建立工程骨架，跑通示例单测、类型检查和纯净导出复验。
告诉我下一步从哪里开始写业务代码。不要初始化 Git 或上传。
~~~

**接管已有项目**时，先用 `audit` 确认现有启动方式、测试和安全限制。准备修改后再调用 `adopt`。生成工具按文件比较差异，旧项目里的自定义测试、动态加载和构建资源需要逐项登记。示例测试通过只说明骨架可运行。详见[接管和升级流程](project-lifecycle/references/bootstrap.md)。

完成初始化或接管后，在目标项目里可从这几处开始。

| 要找什么 | 项目内的位置 |
| --- | --- |
| 新会话必须遵守的规则 | `AGENTS.md` |
| 功能对应的代码、关联文件与测试 | `docs/MAP.md`，大项目按需进入 `docs/ai/modules/` |
| 启动、单测、完整验收和备份命令 | 项目 `README.md` 的「离线验收」章节 |
| 模块职责和兼容约定 | `docs/CONTRACTS.md` |
| 源码范围、排除规则和测试登记 | `scripts/manifest.json` |

## 日常开发

全局 Skill 只在点名或选中时调用。项目已有本地规则和脚本后，普通修改可以直接说「把保存按钮的文案改成保存草稿，检查相关断言」。需要完整管理本次变更时再用 `develop`。仅咨询语法或讨论方案时无需初始化项目。

改动按实际影响判级。一行账号隔离逻辑也会触发最高等级。

| 等级 | 典型改动 | 最低验收要求 |
| --- | --- | --- |
| L0 | 文案、格式 | 主 Agent 核对内容与引用 |
| L1 | 局部功能或缺陷修复 | 主 Agent 运行相关模块测试 |
| L2 | 跨模块行为、公共接口、重大升级 | 至少 2 位独立审查者，执行基础检查和相关集成验证 |
| L3 | 权限、数据隔离、备份恢复、正式发布 | 至少 3 位独立审查者，最终版本完整验证和专项检查 |

- **复核不足**时只能保留待复审候选。脚本核对证据结构与摘要，审查人身份和实际覆盖由主审确认。调用 Skill 不会自动授权推送或发布。详见[验收规则](project-lifecycle/references/acceptance.md)。
- **周期维护**按完成的工作批次计数。通常每 5 批筛查一次，有风险时缩短到 3 批，连续两轮稳定后延长到 10 批。没有后台定时器。无关改进只给建议，另开维护任务用 [evolve](project-lifecycle/references/evolve.md)。
- **备份和隐私**默认在项目外的 `../_archives/<项目名>` 保存快照和证据，可用 `PROJECT_ARCHIVE_ROOT` 改位置。默认不自动清理。敏感信息检查存在漏检可能，公开前请复核导出内容。详见[导航与备份](project-lifecycle/references/develop.md)。

## 命令行试用

以下是终端命令，在本仓库根目录执行。请选用未被占用的示例目录。第一条只预览，第二条才写入。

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

模板 1.1.0 新增命令参数校验、分图收缩时的索引更新和旧版升级保护。运行 `node project-lifecycle/scripts/manage.mjs --help` 可查看当前生成器版本。

- [验证与贡献](CONTRIBUTING.md) · [测试范围](test/README.md) · [提交问题](https://github.com/ZDS36/project-lifecycle-skill/issues/new/choose)
- 更新全局 Skill 后，旧项目不会自动改写。需要迁移时在项目里调用 `$project-lifecycle upgrade`，先核对差异再应用。参见[迁移规则](project-lifecycle/references/bootstrap.md)。

## 许可证

Copyright 2026 [ZDS36](https://github.com/ZDS36)

本仓库采用 [Apache License 2.0](LICENSE)，允许使用、修改、商用和再分发。分发修改版时，请附上许可证副本，在修改过的文件中显著注明已作修改，并按第 4 条保留适用的版权、署名及 [NOTICE](NOTICE) 声明。

修改说明示例，可根据文件格式写成注释。

~~~text
Modified by example-team — updated the Python test runner.
~~~

初始化工具会为新项目生成私有许可占位，项目作者自行选择业务代码的许可。分发包含本仓库代码的内容时，仍应遵守相应许可条款。
