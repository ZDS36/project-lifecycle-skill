# Project Lifecycle

[简体中文](README.md) · **English**　[![CI](https://github.com/ZDS36/project-lifecycle-skill/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/ZDS36/project-lifecycle-skill/actions/workflows/check.yml) · [Apache-2.0](LICENSE)

A Codex skill for setting up a project, navigating unfamiliar code and deciding how much verification a change needs. A copy edit can stay with one agent. A one-line change to account isolation requires independent review.

Start with **`audit`** on an existing codebase or **`init`** in an empty directory. The global skill uses explicit invocation. Once a project has its own map, rules and test runner, routine work can use those directly.

## Install

Use Node.js 22.18+ for the generator. Copy the [project-lifecycle](project-lifecycle/) directory into `~/.agents/skills/`. Keep your existing version if you have customized it. The resulting path should be `~/.agents/skills/project-lifecycle/SKILL.md`.

<details>
<summary><strong>Windows · PowerShell</strong></summary>

~~~powershell
git clone https://github.com/ZDS36/project-lifecycle-skill.git
if ($LASTEXITCODE -ne 0) { throw 'Clone failed. Check the destination directory.' }
Set-Location -LiteralPath './project-lifecycle-skill' -ErrorAction Stop
$base = Join-Path $HOME '.agents/skills'
$target = Join-Path $base 'project-lifecycle'
if (Test-Path -LiteralPath $target) { throw 'Compare the existing version before upgrading.' }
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

Open a new Codex session in your **target project**. Select Project Lifecycle or paste a prompt below. The skill instructions and generated project guides are in Chinese. You can ask Codex for explanations in English.

## Choose a mode

| Situation | Prompt to send to Codex |
| --- | --- |
| Empty directory | `$project-lifecycle init Create a Python skeleton with offline tests. Skip business logic and Git writes.` |
| Unfamiliar repository | `$project-lifecycle audit Find the test entry points and report verification gaps. Keep the audit read-only.` |
| Existing project | `$project-lifecycle adopt Back up the project and try integration in an isolated copy. Preserve the existing CI and tests.` |
| Bug fix | `$project-lifecycle develop Reproduce the dropped CSV row, add a failing test and verify the fix.` |
| New template version | `$project-lifecycle upgrade Show the migration diff and preserve customized files.` |
| Repeated regressions | `$project-lifecycle evolve Review the export module. Keep changes local and prove behavior stays the same.` |

## Try it from the terminal

From this repository root, choose unused destination paths. The first command previews the plan. Only the second applies it.

~~~sh
node project-lifecycle/scripts/manage.mjs init ../sample node
node project-lifecycle/scripts/manage.mjs init ../sample node --apply
cd ../sample
node scripts/lifecycle.mjs verify
node scripts/lifecycle.mjs export-clean ../sample-clean
~~~

The demo verification should report `"status":"pass"` and `"passed":3`. Export returns a file count and digest. Run `node scripts/lifecycle.mjs --help` for available commands. Exit code 1 means failed or pending review. Exit code 2 means blocked.

Choose `node`, `js`, `ts`, `python` or `web`. Generated projects run independently of the skill. Python uses Python 3.10+ and `python -B scripts/lifecycle.py verify`. TypeScript requires a local compiler or `PL_TSC` pointing to `tsc.js`. The static site needs no application build.

## How verification works

| Risk | Examples | Minimum checks |
| --- | --- | --- |
| L0 | Wording, formatting | Primary agent checks content and references |
| L1 | Local behavior change | Primary agent runs focused tests |
| L2 | Shared contracts, cross-module changes | Two independent reviewers, baseline and relevant integration tests |
| L3 | Permissions, isolation, restore, release | Three independent reviewers, full verification of the final candidate and applicable specialist checks |

- Start with `AGENTS.md` and `docs/MAP.md`. Large maps split into module pages. Check dynamic dependencies and register real tests when adopting an application.
- The CLI checks evidence consistency. The lead reviewer verifies identities and coverage. Missing reviewers leave a candidate pending. Publishing needs separate approval.
- Maintenance runs on completed work batches, usually every five, every three with risk signals or every ten after two quiet cycles. There is no background timer.
- Snapshots default to `../_archives/<project>`. Set `PROJECT_ARCHIVE_ROOT` to override. Use trusted projects, isolated data and a reviewed test environment. Inspect exports for sensitive content before sharing.

Updating the global skill leaves existing projects unchanged. Check the generator version with `node project-lifecycle/scripts/manage.mjs --help`. Use `$project-lifecycle upgrade` inside the target project to preview a migration. Resolve conflicts in an isolated copy and verify before applying changes.

[Contribute and test](CONTRIBUTING.md) · [Report an issue](https://github.com/ZDS36/project-lifecycle-skill/issues/new/choose)

## License

Copyright 2026 [ZDS36](https://github.com/ZDS36). Licensed under [Apache-2.0](LICENSE). When redistributing modifications, include the license, mark modified files and retain applicable attribution including the [NOTICE](NOTICE) information. Generated projects start with a private license placeholder. The license still applies to redistributed code from this repository.
