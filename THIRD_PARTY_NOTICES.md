# Third-party notices

## maister

Parts of this plugin are adapted from [maister](https://github.com/SkillPanel/maister), released under the MIT License (full text in [`licenses/maister-LICENSE`](licenses/maister-LICENSE)):

> Copyright (c) 2025-2026 Marek Kaluzny (SkillPanel.com) and Maister contributors

Vendored from upstream tag `v3.0.0`, commit `e4c2cbec3ddad267472832df1af489ad90c0b123` (`plugins/maister/`, version 3.0.0). Releases up to agentic-midas 0.18.0 were ported from version 2.2.6 (commit `a1f05e0aa5fd2333cd3d5081491a0153f7202db3`). Changes made here:

- `.maister/` paths became `.midas/`, and `maister:` skill and agent names became `agentic-midas:`.
- The `development` skill became `develop`: a Midas pre-flight (Azure DevOps work item input with its parent, siblings and comments, the repos in scope, the home's task folder, `/deliver`'s mandate and `--allow`'s supervisor) before it hands the run to the workflow engine.
- The workflow engine reads git, the project profile and the design context from the clone of a home run's first repo (`skills/workflow-engine/scripts/lib/midas-code-root.mjs`, new), and `run-context` lists each repo's standards (the home's standards cascade, its `CLAUDE.md` and `.claude/rules/**`). `reference/midas-develop.md` (new) holds the rules the development workflow's steps point at: per-repo bases and reviews, the task branch, the decision log and card, commits and draft pull requests on Azure DevOps instead of `gh`, the delivery mandate and the supervisor.
- Agents keep a fallback to the repo's `CLAUDE.md` and `.claude/rules/**` when `.midas/docs/INDEX.md` is absent; `spec-auditor` became `spec-file-auditor` to avoid a clash with `/feature`'s; .NET detection in `test-suite-runner`.
- `init`, `standards-discover`, `standards-update` and `docs-manager`: an `--area` focus for large repos; PR review comments read from Azure DevOps (`az devops invoke … pullRequestThreads`) instead of `gh`; .NET, WebForms and Azure Pipelines detection; no bundled baseline standards; `CLAUDE.md` is never rewritten, only a pointer appended after a yes; vision and roadmap docs dropped. PR comments are collected by `skills/standards-discover/scripts/collect-pr-comments.sh` and mined in batches (`references/pr-batch-miner-prompt.md`), which also yields review lessons.
- `update-branch` works from the clone of the repo it updates, and moves a home run's base in its first repo.
- The run display (`hooks/display.mjs`) is registered by `hooks/register.tsx`, since Claude Code takes one hooks module per plugin; its types are merged into `types/index.d.ts`. The 2.x refusal names agentic-midas 0.18.0 as the release to finish an older task on. The other upstream hooks (skill reminder, destructive-command guard, edition check) are not shipped: `hooks/develop.tsx` and `hooks/feature.tsx` cover them.
- Not vendored: the research, performance, migration and product-design workflows.
- `quick-bugfix`: Azure DevOps Bug input, Midas branch and commit conventions, the `CLAUDE.md` standards fallback, a choice for code with no test harness, and its analysis handed to `/develop` as a context pack.

Files adapted from maister:

- `agents/` — `ascii-mockup-generator`, `code-risk-review`, `codebase-analysis-reporter`, `docs-operator`, `e2e-test-verifier`, `explainer-writer`, `gap-analyzer`, `grounding-pack-builder`, `html-companion-writer`, `implementation-planner`, `implementation-runner`, `information-gatherer`, `project-analyzer`, `question-reader`, `simplicity-review`, `spec-conformance-review`, `spec-file-auditor`, `specification-creator`, `standards-scanner`, `task-classifier`, `task-group-implementer`, `test-suite-runner`, `user-docs-generator`, `verification-runner`
- `hooks/display.mjs`, `hooks/post-compact-reminder.mjs`
- `lib/`
- `skills/codebase-analyzer/`
- `skills/develop/SKILL.md` (upstream `skills/development/`)
- `skills/docs-manager/`
- `skills/implementation-plan-executor/`
- `skills/implementation-verifier/`
- `skills/init/`
- `skills/mockup-studio/`
- `skills/orchestrator-framework/`
- `skills/quick-bugfix/`
- `skills/quick-design/`
- `skills/quick-dev/`
- `skills/quick-plan/`
- `skills/run/`
- `skills/standards-discover/` (not `references/pr-batch-miner-prompt.md` or `scripts/collect-pr-comments.sh`)
- `skills/standards-update/`
- `skills/update-branch/`
- `skills/workflow-author/`
- `skills/workflow-engine/` (not `scripts/lib/midas-code-root.mjs` or its test)
- `types/index.d.ts` (the `Display*` types)
