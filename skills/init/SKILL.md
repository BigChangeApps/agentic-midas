---
name: init
description: Set up .midas/ for a repo — tech stack and architecture docs from codebase analysis, the project config and profile, decision cards distilled from the ADRs (plus research folders for decisions still open), then coding standards and review lessons discovered from config, code, docs, CI and the review comments on past Azure DevOps pull requests. Takes --area=<path> to focus a large repo (the BigChange monolith) on one part. On a repo already set up, brings the config, profile and project docs up to date without losing the team's edits. Never rewrites CLAUDE.md. /develop and /quick-bugfix read the result through .midas/docs/INDEX.md.
argument-hint: "[--area=<path>] [--pr-count=50|all] [--adr-research=open|all|none] [--skip-adr] [--standards-from=PATH]"
---

# Initialize Midas docs

Create `.midas/docs/` from real codebase analysis: project docs (tech stack, architecture), the project config and profile, and the coding standards the team actually follows. `/agentic-midas:develop` and `/agentic-midas:quick-bugfix` read them through `.midas/docs/INDEX.md`; without it they fall back to `CLAUDE.md` and `.claude/rules/**`. This plugin bundles no baseline standards: they come from evidence (Phase 9), from the home repo's shared layers (`../../reference/midas-paths.md`, **Standards cascade**), or from another repo with `--standards-from`.

**NOTE**: This skill invokes other skills and subagents at specific phases. Use the **Agent tool with `docs-operator` subagent** (subagent_type: `agentic-midas:docs-operator`) for all docs-manager operations, and **Agent tool** (subagent_type: `agentic-midas:project-analyzer`) for project analysis. Use the **Skill tool** only for standards-discover (Phase 9, the last phase). Phase 8 runs the `adr-distill` workflow inline: read `../adr-distill/SKILL.md` and follow it, then continue here. The Agent tool returns control to this skill after completion; the Skill tool does not.

## Arguments

| Argument | Default | Meaning |
|----------|---------|---------|
| `--area=<path>` | whole repo | Focus analysis, code sampling and PR history on this path (several allowed, comma-separated). Use it in the BigChange monolith, e.g. `--area=BigWeb/InvoiceNew.aspx,BigWeb/js/2.0`. |
| `--pr-count=<n>` | 50 | Completed pull requests whose review comments `standards-discover` reads; `all` reads the whole history in parallel batches. |
| `--adr-research=` | `open` | Passed to `adr-distill --research`: reconstruct research folders for ADRs whose work is still open (`open`), for all (`all`), or none. |
| `--skip-adr` | — | Skip Phase 8. |
| `--standards-from=PATH` | — | Copy standards from another repo's `.midas/docs/standards/` as the starting point. |

When the repo is very large (thousands of source files, several solutions) and no `--area` was given, ask with AskUserQuestion which area to focus on, offering the top-level folders that hold most of the code plus "Whole repo".

## Phase Configuration

| Phase | Subject | activeForm |
|-------|---------|------------|
| 1 | Pre-flight checks | Running pre-flight checks |
| 2 | Analyze project codebase | Analyzing project codebase |
| 3 | Confirm findings & gather context | Gathering project context |
| 4 | Choose where the docs live | Choosing where the docs live |
| 5 | Initialize documentation structure | Initializing documentation |
| 6 | Generate project documentation | Generating project documentation |
| 7 | Validate | Validating initialization |
| 8 | Distill ADRs | Distilling ADRs |
| 9 | Discover coding standards | Discovering coding standards |

**Task Tracking**: Before Phase 1, use `TaskCreate` for all phases (pending), then set sequential dependencies with `TaskUpdate addBlockedBy`. At each phase: `TaskUpdate` to `in_progress` → execute → `TaskUpdate` to `completed`. If skipped, mark skipped phases as `completed` with `metadata: {skipped: true}`. On the update path, Phases 2–9 are skipped and its five steps are tracked the same way instead.

`[check path]`, here and below, is `<plugin root>/skills/docs-manager/scripts/docs-check.mjs`, the plugin root two levels above this skill's base directory, written as an absolute path.

---

## PHASE 1: Pre-flight Checks

1. Find the repo root (`git rev-parse --show-toplevel`); `.midas/` goes there.
2. Read the repo's `origin` remote. Note the Azure DevOps org, project and repo (`git@ssh.dev.azure.com:v3/<org>/<project>/<repo>` or `https://dev.azure.com/<org>/<project>/_git/<repo>`), or GitHub. Note the base branch the way `../../reference/work-items.md` describes it (`BigChange` → `WebRelease2`).
3. **If `--standards-from=PATH` is provided:** resolve the path (absolute or relative to the current working directory) and check `PATH/.midas/docs/standards/` exists. If not, say so and stop — that repo has no standards to copy. Store the resolved standards source path for Phase 5.
4. **If `.midas/docs/` exists**, use AskUserQuestion — "Midas docs are already set up here. What now?":
   - "Update the docs, keep my edits (Recommended)": follow the UPDATE PATH below — survey what is out of date, ask once, change only what is chosen; the standards, decision cards, review lessons and the team's own edits stay
   - "Start over: the old docs move to `.midas/docs.backup-<date>/`": `mv .midas/docs .midas/docs.backup-$(date +%Y%m%d-%H%M%S)` with the Bash tool, then continue with PHASE 2. `.midas/config.yml`, `.midas/tasks/` and `.midas/standard-candidates/` stay where they are. The docs-operator is told the re-initialization is decided, so it does not ask again

   Leaving without changes is the Other answer: stop.

---

## PHASE 2: Project Analysis

Invoke `project-analyzer` subagent via the Agent tool, passing the area (if any) so it samples only there while still reading the repo-wide build and config files, with the model and effort `node ${CLAUDE_PLUGIN_ROOT}/skills/workflow-engine/scripts/workflow.mjs dispatch-model --agent=agentic-midas:project-analyzer --host=claude` prints just before (`../workflow-engine/references/verbs.md` § *Model and effort on every agent call*; each `docs-operator` call below runs it the same way, with `--agent=agentic-midas:docs-operator`).

**The analyzer runs whatever the project's size.** The analysis is its work: never inspect the codebase in its place, and a small, simple or familiar project is no reason to. Phase 3's confirmation is built from its report, and the same holds for standards-discover's subagents in Phase 9.

Wait for completion. Store analysis results for use in Phases 3, 5 and 6.

---

## PHASE 3: Confirm Findings & Gather Context

Every question here carries its own context — the findings go in the question, never in a message above it. Every question offers at least two real options — one option is nothing to choose, and Claude Code's question tool refuses it: a finding with nothing to choose is stated, never asked.

**Step 1 — Confirm the analysis.** One AskUserQuestion whose question lists what was detected, one line each: project type, language and framework (.NET target frameworks, WebForms), architecture, the main tech stack, the pipelines, anything the analyzer flagged as custom or low confidence, and the project profile fields (Phase 5 Step 3) the analysis could not settle, by what each asks ("Not found: where it deploys, who reaches it, who uses it"), so a correction can settle them. For an area, the question also says what the area is and how it fits the repo. Options: "Looks right (Recommended)" and one to three generated corrections, drawn from what the analyzer was least sure of ("It's a monorepo, not a single app", "The data access is Dapper, not EF Core"). A free-text correction is the Other answer. Apply corrections before going on.

**Step 2 — Project context, one page.** One AskUserQuestion call with up to two questions, for what the code can't tell:
- **Description**: what the project — or the area — is for, drafted from the README and the analysis in one or two sentences, quoted in the question itself ("Describe the project as: '…'?"), with "Use this (Recommended)" and one generated alternative — a shorter wording, or one built on another reading of what the project is — its full text in the option's description; the user's own wording is the Other answer. When no real alternative exists, the description is not asked: Phase 7's summary states it, and the documents it lands in can be edited. The project name comes from the manifest or folder and is not asked.
- **Constraints** (optional): one to three generated constraints worth recording, drawn from the analysis — legacy code no one may touch, a part in migration, a framework pinned to an old version — plus "Skip". The constraint the analysis best supports comes first, marked "(Recommended)", the question saying in a few words what it rests on; with none supported, "Skip" is.

Each question's default is its recommended option. "Skip" is offered on an optional question, never its default, unless it is the option recommended: a user who confirms the page as it stands takes what the analysis supports.
<!-- plain-picker
The page is one form of up to two properties, each `"type": "string"` — the question tool refuses a property without its type — and a choice of its options: `oneOf` entries of `const` (the option's id) and `title` (its label, "(Recommended)" on the recommended one), never a bare `enum` of labels — with `default` the recommended option's id.
-->

**Step 3 — Which project documents.** AskUserQuestion — "Which project documents should be written? The tech stack is always included.":
- "Tech stack and architecture (Recommended)" — recommended for a standard, frontend-only or backend-only project, and for any `--area`
- "Tech stack only" — recommended instead for a monorepo or umbrella taken whole

Store selections for Phase 6.

---

## PHASE 4: Choose Where the Docs Live

First run `node ${CLAUDE_PLUGIN_ROOT}/scripts/midas-paths.mjs` and show its `warnings` once. When its `mode` is `home`, task folders live in the home repo and its config decides whether they are shared: ask only whether to commit `.midas/docs` or keep `.midas/` local, don't touch `.midas/tasks` in `.gitignore`, and leave `tasks_shared` out of this repo's config.

Otherwise, check whether the repo already commits any Claude files (`git ls-files CLAUDE.md .claude`) and whether `.gitignore` ignores `.claude/` or `.midas/`. Then ask with AskUserQuestion:

- **"Commit .midas/docs and .midas/tasks with the repo"** — the team shares the standards and the task folders: research, specs, plans and the decision logs behind decision cards. Recommend this when the team wants decisions recorded in the framework rather than in ADR files: `/develop` then records new decisions as cards backed by their task folder, and `adr-distill --rehome` can retire the ADR folder. Sets `tasks_shared: true`.
- **"Commit .midas/docs only"** — the team shares the standards; task folders stay personal. Add `.midas/tasks/` to `.gitignore` — a repo change you'll show in the summary, not commit. Sets `tasks_shared: false`.
- **"Keep .midas/ local"** — add `.midas/` to `.git/info/exclude`, which no one else sees. Recommend this when the repo commits no Claude files or ignores `.claude/` (as the BigChange monolith does): sharing docs there is a team decision. Sets `tasks_shared: false`.

`.midas/scratch/` is never committed, whatever the answer. Never commit anything yourself.

---

## PHASE 5: Initialize Documentation Structure

**Step 1 — The structure.** Invoke `docs-operator` subagent via Agent tool (subagent_type: `agentic-midas:docs-operator`, model and effort from `node ${CLAUDE_PLUGIN_ROOT}/skills/workflow-engine/scripts/workflow.mjs dispatch-model --agent=agentic-midas:docs-operator --host=claude`, run just before) with prompt:

> "Initialize documentation structure. [If --standards-from: Standards source path: <resolved path>/.midas/docs/standards/. Copy its category folders, whole.] [Otherwise: Create no standard files — standards-discover writes them from evidence.] Do NOT copy project templates — only create the project/ and standards/ directories. Project documentation will be generated in Phase 6 with real content from project analysis. Area: <area or 'whole repo'>. Check: [check path]. Do not touch CLAUDE.md. [After Phase 1's start over: the re-initialization is decided.]"

Wait for docs-operator to complete, then continue with Steps 2 and 3 and go on to Phase 6.

**Step 2 — Scaffold project config** (directly — not via docs-operator). `.midas/config.yml` is where a project toggles output, records its area and task sharing, and chooses its subagents' models. The blocks below are the normative definition of the keys, their types and their defaults in this edition — write them verbatim, apart from the values Phase 4 and `--area` fill in and the one `Explore` line the size rule picks.

- **No `.midas/config.yml`**: create it (Write tool) with the output keys and then the `subagents` block.
- **A `config.yml` without one of the output keys**: add each missing key with its comment lines after the last output key the file holds, else at the top, and change no other line. In home mode `tasks_shared` is never added (Phase 4).
- **A `config.yml` with no top-level `subagents:` key** (a line beginning `subagents:`; a commented one does not count): append the `subagents` block at the end of the file, after one blank line, and change no other line of it.
- **A `config.yml` that has a `subagents:` key**: leave that block as it is.

```yaml
# Midas project configuration (agentic-midas plugin).
# html_output — generate the operator dashboard (dashboard.html + dashboard-data.js,
# auto-opened in your browser) and the HTML companion reports (.html twins of spec,
# implementation plan and verification). Set to false for markdown-only runs.
# Markdown artifacts, their TL;DR summary blocks, and orchestrator-state.yml are
# produced regardless. Default: true.
html_output: true

# mockup_format — how UI mockups are rendered when a workflow generates them
# (develop's ui-mockups node, or /agentic-midas:mockup-studio).
# A mockup turn reads it when no format is passed.
#   html  (default): HTML pages and a version gallery page, written as .html files to open.
#   ascii          : terminal ASCII mockups via the ascii-mockup-generator agent (no Node/browser needed).
# Only html or ascii: a written scope is asked for per turn with `format: scope`, never set here.
# Auto-falls back to ascii when Node.js is unavailable. Default: html.
mockup_format: html

# area — the paths init focused on; standards-discover and /develop read it. Empty for the whole repo.
area: [<paths from --area, or empty>]

# tasks_shared — .midas/tasks/ is committed with the repo; /develop stages its task folder
# and records decisions as cards. Default: false. Left out in home mode: the home's config decides.
tasks_shared: <true or false, from Phase 4>
```

The `subagents` block holds agentic-midas's built-in values, written out so the team sees and edits what applies:

```yaml
# subagents — which model and effort agentic-midas's subagents run on, per host. These are
# agentic-midas's built-in values; an agent no entry names runs on your session's model.
# A run freezes this block when it starts, so an edit applies to the next run.
subagents:
  tiers:                       # the ladder; a task group's planner tier picks a rung
    light:    { claude: haiku,  copilot: claude-haiku-5.5, effort: high }
    standard: { claude: sonnet, copilot: claude-sonnet-5.5 }
    deep:     { claude: opus,   copilot: claude-opus-5.5, premium: true }  # Copilot bills it 15x
  agents:
    Explore: { tier: light }   # the codebase scouts agentic-midas starts
    project-analyzer: { tier: light }
    # the docs operator and the standards scans: your session's model on Claude Code, standard on Copilot
    docs-operator: { tier: { claude: inherit, copilot: standard } }
    standards-scanner: { tier: { claude: inherit, copilot: standard } }
    task-classifier: { tier: light }
    test-suite-runner: { tier: light }
    html-companion-writer: { tier: light }
    question-reader: { tier: light }
    # the reviewers: deep on Claude Code, standard on Copilot, which bills its deep model 15x
    spec-conformance-review: { tier: { claude: deep, copilot: standard } }
    code-risk-review: { tier: { claude: deep, copilot: standard } }
    simplicity-review: { tier: { claude: deep, copilot: standard } }
    spec-file-auditor: { tier: { claude: deep, copilot: standard } }
    task-group-implementer:
      choose: by-plan-tier     # each task group on the cheapest model for its planner tier
      allowed: [light, standard, deep]
      unassessed: standard     # a group the plan gives no tier
      ceiling:                 # a failed group is retried once a rung up, never past this
        claude: deep
        copilot: standard      # Copilot bills its deep model 15x
      # budget: { deep: 3 }    # cap the groups a run sends to a rung: a fourth deep group asks first
  workflows:                   # the verification fix loop's fixes run on your session's model
    development: { nodes: { verification: { agents: { task-group-implementer: { model: inherit } } } } }
  # presets:                   # named model + effort pairs to pin an agent to
  #   scout: { claude: haiku, copilot: gpt-6-luna, effort: low }
  # default: { tier: standard }  # every agent no entry names, here or in agentic-midas's own table
# Copilot cells are model ids as /model lists them; Claude cells are haiku, sonnet, opus or fable;
# inherit, in a cell or as an entry's model, is your session's model.
# effort is low, medium, high, xhigh or max; inherit sends none. An entry's own effort beats its rung's.
```

**The size rule.** `LARGE_CODEBASE_FILES = 2000`. Count the project's files: in a git repository, the files `git ls-files` lists outside `.midas/`; outside one, every file under the project root, skipping `node_modules`, `vendor`, `dist`, `build` and every directory whose name starts with a dot. When the count is above `LARGE_CODEBASE_FILES`, write the `Explore` line as

```yaml
    Explore: { tier: standard, effort: high }  # over 2000 files: a codebase this size needs a stronger scout
```

with `LARGE_CODEBASE_FILES`'s value as the number in the comment. Otherwise write the block as it stands. The count and the choice go in Phase 7's summary.

**Step 3 — Write the project profile.** The `project:` key of `.midas/config.yml` says what the project is, so the reviewers check what applies to it — no health endpoint or rate limits for a CLI, no down-migrations without a data store. Fill its fields from Phase 2's analysis, with Phase 3's corrections applied (the update path fills in only the fields an existing block lacks, UPDATE PATH Step 3):

| Field | From |
|---|---|
| `kind` | the project type and entry points: `web-app`, `service`, `daemon`, `cli`, `library`, `plugin`, `desktop`, `mobile`, `data-pipeline` or `infra` |
| `runtime` | the main language and its version, as free text (`"node 20"`, `".NET 10"`, `".NET Framework 4.8"`) |
| `deploy` | the infrastructure found: `none`, `local`, `container`, `kubernetes`, `serverless`, `package-registry` or `app-store` |
| `exposure` | who reaches its entry points: `local`, `internal` or `public` |
| `data` | the stores it writes (`[sqlserver, files]`); `[]` for none |
| `scale` | who uses it, from what the code shows — per-user accounts or sessions, tenant or organisation keys on its data — or the user's answer: `single-user`, `team` or `multi-tenant` |
| `ui` | `none`, `web`, `tui` or `native` |

Leave out any field the analysis or a correction does not settle; a guess is worse than a gap, because a field rules checks out. `deploy`, `exposure` and `scale` are settled only by something found — a deploy configuration, a container or infrastructure file, a bind address, a public route, accounts or tenant keys in the data model — or by the user's answer; finding nothing settles nothing, so `none`, `local` or `single-user` is never written for lack of evidence. A field Phase 3 Step 1 named as not found stays out unless a correction settled it, as that question told the user. Write the fields as one JSON object, with the file tool, to `.midas/.project-profile.json` beside `config.yml`, and hand it to the workflow engine's `project-profile` verb, from the project root: `node <plugin root>/skills/workflow-engine/scripts/workflow.mjs project-profile --patch-file=.midas/.project-profile.json`. The file carries the JSON so no shell has to quote it — PowerShell and cmd.exe have no here-string — and the verb deletes it once the block is written; a refusal keeps it, to correct and send again. It writes the block only when `config.yml` has no top-level `project:` key — appended after one blank line, every other line unchanged — and leaves an existing key alone; a field left out, or one with a value it does not take, is written commented out with the values it takes, the latter with a `warning:` line. Its JSON reply says what it did (`action`: `created`, `appended` or `kept`) and the block it wrote; keep both for Phase 7's summary.

---

## PHASE 6: Generate Project Documentation

**IMPORTANT**: Only generate docs selected in Phase 3.

Print the template of each selected doc type, all in one command from the project root: `node <plugin root>/skills/workflow-engine/scripts/workflow.mjs reference`, the plugin root two levels above this skill's base directory, as an absolute path, with one `--at` per template below. Never open the files with the read tool: they sit outside the project, and a host may stop the run to ask before that read.
- Tech Stack (always) → `--at="skills/init/references/tech-stack-template.md"`
- Architecture selected → `--at="skills/init/references/architecture-template.md"`

Fill templates using:
- Analysis report data (tech stack, solutions and projects, pipelines, structure)
- User-provided context from Phase 3 (the description in each Overview, the constraints where they apply — a migration under the tech stack's Migration Path)
- Auto-detected project characteristics

For an area, describe the area first and the rest of the repo only as far as the area depends on it. Write each file to `.midas/docs/project/`.

---

## PHASE 7: Validate

**Step 1**: Invoke `docs-operator` subagent via Agent tool (subagent_type: `agentic-midas:docs-operator`, model and effort from `node ${CLAUDE_PLUGIN_ROOT}/skills/workflow-engine/scripts/workflow.mjs dispatch-model --agent=agentic-midas:docs-operator --host=claude`, run just before) with prompt:

> "Refresh INDEX.md with the project documentation written in Phase 6 as changed. Area: <area or 'whole repo'>. List the repo's existing guidance (CLAUDE.md files, .claude/rules/**, adr/, CONTRIBUTING.md) under 'Existing sources'. Check: [check path]. Then check the CLAUDE.md integration: report whether CLAUDE.md points at .midas/docs/INDEX.md; do not edit it."

Wait for docs-operator to complete, then immediately continue with Step 2.

**Step 2 — CLAUDE.md pointer.** If the repo has a `CLAUDE.md` without a pointer to `.midas/docs/INDEX.md`, ask with AskUserQuestion whether to append the section from `../docs-manager/references/claude-md-template.md` to the end of it — never rewriting or reordering what's there: "Append it (Recommended)" / "Skip". With no `CLAUDE.md`, ask whether to create one holding only that section — and if the docs are local (Phase 4), say it would be an untracked file. "Skip" is fine: `/develop` and `/quick-bugfix` read INDEX.md either way. On a yes, invoke `docs-operator` as Step 1 does: "Manage CLAUDE.md Integration: the user agreed to [append the pointer | create CLAUDE.md with it]."

**Step 3**: Display comprehensive summary. Include any failure docs-operator reported.
- Project analysis results (type, language, framework, architecture), the area and how it fits the repo, and the project description as written when Phase 3 did not ask it
- Structure created (tree with check marks for created items), and where the docs live: committed or local, `tasks_shared`, and any `.gitignore` or `.git/info/exclude` change to review
- Documentation status (which docs generated; the standards copied with `--standards-from`, else that standards come in Phase 9)
- Project config: whether `.midas/config.yml` was created, had keys or the `subagents` block appended, or already held them and was left alone; the file count and the `Explore` tier it chose; and the `subagents` block written or appended, as written. Note that the block governs the agent calls agentic-midas makes; the explore agents a host's own plan mode starts are outside it
- Project profile: whether the `project:` block was written or appended, or an existing one was left alone; the block written, as written, with each field it left commented out and any `warning:` line, and a line asking the user to fill in those fields, since they decide which checks the reviewers apply; and that a run freezes the profile when it starts, so a correction reaches the next run
- The CLAUDE.md pointer: appended, created, already there, or skipped
- Key findings (strengths, opportunities)

---

## PHASE 8: Distill ADRs

Skip with `--skip-adr`, or when no ADR folder exists (`adr/`, `docs/adr/`, `docs/decisions/`, … — see `../adr-distill/SKILL.md`).

Read `../adr-distill/SKILL.md` and run its Phases 1-6 inline with `--research=<--adr-research>`, tracking it as this one phase. It writes the decision cards to `.midas/docs/decisions/`, offers their constraints as standards, adds `## Key Decisions` to `architecture.md`, and reconstructs research folders under `.midas/tasks/research/` for decisions still open. To move every ADR into the framework later, run `/agentic-midas:adr-distill --rehome` (needs `tasks_shared: true`). Running it before standards discovery lets Phase 9 treat the cards as existing guidance instead of re-deriving the ADRs.

---

## PHASE 9: Discover Coding Standards

Invoke the `agentic-midas:standards-discover` skill via the Skill tool:

> "Run standards discovery with --scope=full --pr-count=<n> [--area=<paths>]. This is part of /agentic-midas:init."

It reads the home's inherited standards first, then runs its own review and approval flow (standards, then review lessons), asking which rule holds wherever a finding contradicts a standard already there — one copied with `--standards-from`, or a constraint Phase 8 applied. Let it run its full workflow — this is the last phase of init, so context handoff is fine here.

When it finishes, give a short summary — the counts standards discovery closed with, as it gave them, never a recount: decision cards and research folders from Phase 8, standards discovered and applied, review lessons written per module, PRs read and how many had review comments; every contradiction with an existing standard, the rule that now holds for each settled one and both rules with their files for each one left unsettled; and the next steps (review `.midas/docs/`, commit it if the docs are shared, start work with `/agentic-midas:quick-bugfix` or `/agentic-midas:develop`, and keep the documents current — INDEX.md is refreshed for you, never edited by hand).

---

## UPDATE PATH: Bring an Existing Setup Up to Date

For a repo that already has `.midas/docs/`. It brings the config, the project profile and the two project documents init writes — tech stack and architecture — up to date with the code and with what this version of init writes, without losing the team's edits. Three rules hold throughout:
- **Only additions are recommended**: a missing key, block, profile field or project document. An existing config value, profile field or document changes only through a choice made for that one line or file.
- **Init writes no standard.** Nothing under `standards/`, `decisions/` or `knowledge/` is copied or rewritten by init. Standards come from `/agentic-midas:standards-discover` and `/agentic-midas:standards-update`, decision cards from `/agentic-midas:adr-distill`.
- **Other documents are only indexed.** Markdown the team added under `.midas/docs/` beyond the two is never rewritten, refreshed or called stale; Step 4 gives an unindexed one its entry. The index is never built from the documents' own metadata.

**Step 1 — Survey.** Read-only: nothing is written in this step.
1. **Analysis.** Invoke project-analyzer as Phase 2 does — its model and effort rule, whatever the project's size, and the area from `--area` or else the config's `area`.
2. **Config.** Compare `.midas/config.yml` with what Phase 5 Step 2 writes today: the output keys and the `subagents` block, its `Explore` line as the size rule picks it for the project now. Compare by key path and value; comments, spacing and order do not count, and a commented-out line is not a value. Each key the shipped blocks hold is one of three:
   - *missing* from the file — a top-level key, the `subagents` block, a block or an entry inside it (an agent the block now names, `workflows`): an addition, recommended;
   - *set to another value* — `docs-operator: { tier: light }` where the block now gives a tier per host, a `budget` line the block now ships commented out: offered, never recommended, because a value an earlier init wrote cannot be told apart from the team's choice;
   - *the same*: nothing to do.

   `area` and `tasks_shared` are the team's answers, never compared: a missing `area` is added empty, and a missing `tasks_shared` (repo mode only) is a finding naming the question Phase 4 asks. A key the file sets that the shipped blocks do not hold is the team's, and is left alone. Then run `node <plugin root>/skills/workflow-engine/scripts/workflow.mjs validate --definition=<plugin root>/skills/workflow-engine/workflows/development.yml` from the project root and keep its `subagents-` and `project-profile:` warnings: one on a line the shipped block or the analysis gives a replacement for is offered like a differing value; any other is a finding.
3. **Profile.** Compare the `project:` block with the profile the analysis supports, by Phase 5 Step 3's table and its evidence rules. A field the block lacks, leaves empty or holds commented out, and the analysis settles, is an addition. A field the block sets and the analysis contradicts is offered, never recommended. A field the analysis cannot settle is a finding naming what it asks.
4. **Project documents.** Tech stack and architecture under `.midas/docs/project/`. A missing one is an addition, recommended — for a monorepo or umbrella taken whole only the tech stack, the architecture offered, as in Phase 3 Step 3. A present one is read against the analysis, and each statement the analysis contradicts — a framework replaced, a version moved, a component gone — is collected as the passage and its correction; a document with any is a refresh offer, never recommended. No other document is compared.
5. **Standards.** Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/midas-standards.mjs --paths` from the project root. When it prints no file — no standard in the repo and none inherited from the home — that is a finding with the `/agentic-midas:standards-discover` command. Its warnings are findings too.
6. **Index.** Run the check (`[check path]`) from the project root. Its failures — unindexed documents, dead or duplicate entries, conflict markers, no index — are findings Step 4 repairs.

**Step 2 — One decision.** One AskUserQuestion, carrying the whole survey in the question: every proposed change by area (config, profile, project documents), one line each, marked recommended or offered, each offer saying what it would change; then the findings with nothing to choose, stated, not asked — the index check's failures, the standards finding, a missing `tasks_shared`, the validate warnings with no replacement and the profile fields the analysis could not settle; then whatever the analyzer was unsure of that a proposal rests on; and that INDEX.md is repaired whatever the answer, and a missing CLAUDE.md pointer asked after. Options:
- "Apply the recommended changes (Recommended)": the additions, nothing else
- "Choose change by change": the pages below
- "Leave everything as it is": nothing from the survey is applied; Step 4 still runs

With offers but no addition, the first option would apply nothing, so it is left out and "Leave everything as it is" is the recommended one. A correction to the analysis is the Other answer: apply it, work out again the proposals it touches, and ask again. With nothing to add and nothing to offer, nothing is asked: go on to Step 4, and the summary says the setup is current.

**Choose change by change.** Area by area, at most four questions to a page, each page one AskUserQuestion call:
- an area's additions together, listed in the question: "Add them (Recommended)" / "Skip them";
- every offer on its own — one config line, one profile field, one document: "Keep it as it is (Recommended)" / "Take the change", the question naming the line or the file, its current text and the change; for a document, each contradicted passage and its correction.
<!-- plain-picker
A page is one form of up to four properties, each `"type": "string"` and a choice of its options: `oneOf` entries of `const` (the option's id) and `title` (its label, "(Recommended)" on the recommended one), with `default` the recommended option's id.
-->

**Step 3 — Apply only what was chosen.**
- **Config.** With no `config.yml`, or no `subagents` key, write it or append the block as Phase 5 Step 2 does. Otherwise each chosen change is a line-level edit with the Edit tool, so every other byte of the file stays: an addition goes in after the nearest key before it in the shipped block that the file has, at its siblings' indentation, with the shipped line's comment — a missing output key before the `subagents` block and its comment lines; a chosen value replaces that entry's line or lines with the shipped ones. An entry the file does not hold as lines of its own — a block written on one line, or laid out differently — is not edited: the summary gives the change as text to paste.
- **Profile.** For the additions, send the profile the analysis supports, as Phase 5 Step 3 builds it, as one JSON object in `.midas/.project-profile.json`, written with the file tool as Phase 5 Step 3 does, to `node <plugin root>/skills/workflow-engine/scripts/workflow.mjs project-profile --fill --patch-file=.midas/.project-profile.json`. It writes only the fields the block lacks, leaves empty or holds commented out, and leaves every field the block sets alone; with no `project:` key it appends the block as a first run does. Keep its reply (`action`, the block, any `warning:` line) for the summary. A chosen change to a set field is a line-level edit of that line.
- **Project documents.** A missing document is written as Phase 6 writes it, from its template and the analysis, the project's description taken from the README and the existing documents — Phase 3 is not asked. A chosen refresh changes only the passages its question showed; every other line stays as the team wrote it.
- Nothing is written under `standards/`, `decisions/` or `knowledge/`.

**Step 4 — Refresh INDEX.md and the pointer.** Always, whatever Step 2's answer: invoke docs-operator as Phase 7 Step 1 does, with the documents Step 3 wrote as changed — none after "Leave everything as it is". The refresh gives an unindexed document its entry, drops dead ones and brings the Existing sources in line, keeping every other entry. Then ask about a missing CLAUDE.md pointer as Phase 7 Step 2 does; nothing is added to CLAUDE.md without that yes.

**Step 5 — Summary.** Include any failure docs-operator reported.
- Changed: each config line added or replaced; the profile reply, its block as it now reads, with each field still commented out and a line asking the user to fill those in; each document written or refreshed
- Kept: each offer declined or not taken, and each change given as text to paste
- Remaining drift: the validate warnings with no replacement, the profile fields the analysis could not settle, and a missing `tasks_shared`
- INDEX.md: what the refresh changed, and the check's result; the CLAUDE.md pointer: appended, created, already there, or skipped
- Standards: the Step 1 finding, if any, with its command; and that `/agentic-midas:standards-discover` re-reads the code and recent PR reviews, and `/agentic-midas:adr-distill` refreshes the decision cards after an ADR changes
- That a run freezes the config and the profile when it starts, so a change reaches the next run

---

## Error Handling Principles

- If `.midas/docs/` creation fails: check permissions, suggest manual creation
- If project-analyzer or docs-operator fails: ask with the cause in the question — "\<What\> failed: \<cause\>. What now?" — "Retry (Recommended)" / "Continue with manual input". Two retries at most, then manual instructions
- docs-operator asks nothing: a choice it returns under `decisions_needed` is asked here, in the same form, and the operation is called again with the answer
- Never auto-rollback — always ask user before destructive actions
- Never commit anything; repo changes (`.gitignore`, `CLAUDE.md`) are shown in the summary for the user to commit
