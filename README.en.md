# Project Lifecycle

[简体中文](README.md) · **English**　[![CI](https://github.com/ZDS36/project-lifecycle-skill/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/ZDS36/project-lifecycle-skill/actions/workflows/check.yml) · [Apache-2.0](LICENSE)

**Just type `$project-lifecycle` and describe your goal.** Codex selects a workflow using your request and the project context. Version 1.4.1 keeps all six original commands.

~~~text
$project-lifecycle Find the gaps in this project's tests. Give me recommendations only.
~~~

The global skill only loads when selected explicitly. Project rules, maps and test runners remain available independently.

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

## Say what you need

| Example prompt | Workflow |
| --- | --- |
| `$project-lifecycle I want a household ledger I can open in a browser without internet. Prepare the empty folder first.` | Initialize |
| `$project-lifecycle Integrate these conventions into our existing repo and keep our CI.` | Adopt |
| `$project-lifecycle Fix the missing final row in CSV exports. Add a regression test.` | Develop |
| `$project-lifecycle Identify the top release risks. Do not edit files.` | Read-only audit |
| `$project-lifecycle Preview changes from the latest local project template. Don't apply them.` | Preview an upgrade |
| `$project-lifecycle Consolidate duplicate validation logic and prove behavior stays the same.` | Focused maintenance |

**Just the name?** Send `$project-lifecycle` alone for read-only guidance. An empty folder, an existing codebase and a managed project get different next steps. The skill can compare local template versions without contacting a server. Missing context or an ambiguous target calls for clarification. No files are created by this guidance step.

Upgrading a dependency is development. Migrating a managed template is an upgrade. Requests for advice stay read-only. A request to check and improve a project can start scoped maintenance.

When context resolves the goal, Codex proceeds directly. If “upgrade the framework” is ambiguous, a managed Vue project might get two choices.

1. Preview the project template changes without writing files.
2. Upgrade Vue and fix compatibility issues, which changes files.

Reply with a number. Prior read-only limits still apply. In unattended runs or when asked to skip questions, Codex finishes clear, independent tasks and lists unresolved choices without applying them.

<details>
<summary>Original commands remain available</summary>

- `$project-lifecycle init` for a new project
- `$project-lifecycle adopt` to onboard an existing project
- `$project-lifecycle develop` for a feature or fix
- `$project-lifecycle audit` for a strictly read-only review
- `$project-lifecycle upgrade` for managed templates
- `$project-lifecycle evolve` for maintenance

Append your task to the command. Explicit modes respect preview and read-only limits. A conflicting instruction does not grant permission to make changes.

</details>

## Functional review in 1.4.1

For major refactors and full deliveries, [reviewers](project-lifecycle/references/acceptance.md#功能完整性) compare the stable version, starting workspace and candidate. This can reveal missing features that predate the task. Separate authorized changes from old and new regressions, then assess delivery risk. Scripts cannot decide which features to restore.

## Less repeated work

For a missing payment, trace the existing exporter and its callers, reproduce the failure in a test and fix the shared cause. Reuse verified information while inputs and conditions hold. Summarize long logs and retain the evidence, risks and gaps.

Explore alternatives freely and widen the investigation when evidence is incomplete. All verification and independent review requirements still apply. Token usage varies with the task and cache. No Ponytail installation is required. Updating the global skill activates the new [development guide](project-lifecycle/references/develop.md). Preview and approve a separate template upgrade to update an existing project's `AGENTS.md`. Conflicting edits to that file stop the upgrade.

## What changed in 1.3.0

Describe where you want to use the app in everyday language. You do not need to pick a language or remember a command. Try “My exported statement drops the last payment. Fix it and try again.” Or “Make a fresh copy and check whether price lookup still works.”

- The project runner checks L1 evidence against declared dependencies. Use `impact` for inputs and consumers. `status` supplies a draft with approval left unset. Join multiple run IDs with commas. Review `countChanges` before adjusting counts.
- Register dependencies in `map[].related` and test `inputs`. Include required data in `source`, `release` and `runtimeRequired`. Mark intentionally source-only resources in `sourceOnly`. Explicitly review data files, additional documents and pages even under a listed directory. Generated navigation pages and standard documents have built-in rules. Inspect code and text for private content. The verification copy receives only basic system and tool settings.
- Register real test IDs from `tests` or `special` in `business`. Verification distinguishes `framework` from `registered`. On trusted projects, `verify-export` verifies the working tree and a new source copy. `export-clean` only copies and checks files. Review actual assertions and test release artifacts separately.
- Discovery looks up to four directories deep, examines at most 1,600 entries and lists up to 24 resource candidates. Review ambiguous or mixed applications before onboarding. Preserve existing documentation when merging the verification section.

## Try it from the terminal

Natural-language routing happens in Codex. The terminal commands keep their original arguments. From this repository root, choose unused destination paths. The first command previews the plan. Only the second applies it.

~~~sh
node project-lifecycle/scripts/manage.mjs init ../sample node
node project-lifecycle/scripts/manage.mjs init ../sample node --apply
cd ../sample
node scripts/lifecycle.mjs verify
node scripts/lifecycle.mjs export-clean ../sample-clean
~~~

The demo verification should report `"status":"pass"` and `"passed":3`. Export returns a file count and digest. Run `node scripts/lifecycle.mjs --help` for available commands. Exit code 1 means failed or pending review. Exit code 2 means blocked.

Choose `node`, `js`, `ts`, `python` or `web`. Generated projects run independently of the skill. Python uses Python 3.10+ and `python -B scripts/lifecycle.py verify`. TypeScript requires a local compiler or `PL_TSC` pointing to `tsc.js`. Open the static demo directly from disk or run its local preview.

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

Updating the global skill leaves existing projects unchanged. Check the generator version with `node project-lifecycle/scripts/manage.mjs --help`. In the target project, send `$project-lifecycle upgrade Preview the migration only. Do not apply it.` Resolve conflicts in an isolated copy and verify before applying changes.

[Contribute and test](CONTRIBUTING.md) · [Report an issue](https://github.com/ZDS36/project-lifecycle-skill/issues/new/choose)

## License

Copyright 2026 [ZDS36](https://github.com/ZDS36). Licensed under [Apache-2.0](LICENSE). When redistributing modifications, include the license, mark modified files and retain applicable attribution including the [NOTICE](NOTICE) information. Generated projects start with a private license placeholder. The license still applies to redistributed code from this repository.

1.4.0 shares SHA-256 objects within a project. Keep ten ordinary changes plus pinned, failed and latest full baselines. Legacy archives stay intact. Use the project runner’s `space` and `cleanup` for read-only reports and `restore` for a new external directory. Manual mode never reclaims space automatically. Optionally run `node project-lifecycle/scripts/manage.mjs register TARGET` with an absolute path, then `space --all`, or use `space TARGET1 TARGET2` directly. Set `PL_PROJECTS` to override the per-user registry directory.
