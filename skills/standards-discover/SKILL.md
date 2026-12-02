---
name: standards-discover
description: Discover coding standards from config files, code patterns, docs (CLAUDE.md, .claude/rules, ADRs and their distilled decision cards), CI pipelines and the review comments on completed Azure DevOps pull requests — hundreds of PRs, mined in parallel batches. Scores each finding by evidence, asks before applying, writes approved standards to .midas/docs/standards/ and the reviewers' one-off lessons to .midas/docs/knowledge/review-lessons/. Takes --area to focus a large repo.
argument-hint: "[--scope=full|quick|<group>] [--area=<paths>] [--pr-count=50|all] [--confidence=60] [--auto-apply] [--skip-external]"
---

# Standards Discovery Skill

Analyzes multiple project sources in parallel to discover coding standards, conventions, and best practices. Aggregates findings with confidence scoring, asks the user which to keep, and applies approved standards via the `docs-operator` subagent. Review comments yield two outputs: **standards** (conventions seen in 2+ PRs) and **lessons** (domain knowledge and pitfalls a reviewer pointed out, even once).

## Core Principles

1. **Parallel Execution**: Launch discovery subagents concurrently, never one after another
2. **Evidence-Based**: Every finding must cite specific files, line counts, config rules, ADRs or PR comment links as evidence
3. **Confidence Scoring**: Multi-factor confidence based on source count, consistency, explicitness, evidence and PR feedback
4. **Deduplication**: Same standard found across sources merges into single finding with combined evidence
5. **Graceful Degradation**: Skip unavailable sources (no `az` sign-in, no docs) without failing entire workflow — a source that is not there is skipped and named, never an error
6. **Node Is Enough**: Every command this skill runs is a plain read-only command or one of its Node scripts by absolute path, each run as a command of its own — no `&&`, `;`, pipe, here-string or inline `node -e` script — so it reads the same in bash, PowerShell and cmd.exe. Nothing here calls `python` or needs `gh`. The one exception is the PR collection script, `scripts/collect-pr-comments.sh`, which needs bash, `az` and `python3`: where it cannot run, PR mining is a skipped source like any other
7. **No Copies of Existing Guidance**: a rule already stated in `CLAUDE.md`, `.claude/rules/**`, a decision card in `.midas/docs/decisions/` or a standard this repo inherits from the home repo stays there. Record it only when another source adds something (a PR thread showing how it's applied, a detail the rule lacks); INDEX.md links the existing files
8. **This Repo Only**: discovery writes to this repo's `.midas/docs/`. It never writes to the home repo and never replaces an inherited standard unless the user picks that for the one file

---

## Input Parameters

| Parameter | Default | Description |
|-----------|---------|-------------|
| `--scope` | `full` | Discovery scope: `full`, `quick`, a group the group table holds (Phase 1 lists them), or a folder already under `.midas/docs/standards/` or inherited from the home repo |
| `--area` | `area` in `.midas/config.yml`, else the whole repo | Paths to focus config reading, code sampling and PR history on |
| `--confidence` | `60` | Minimum confidence threshold (0-100) for displaying findings |
| `--auto-apply` | `false` | Auto-apply standards with confidence >= 90% without asking |
| `--skip-external` | `false` | Skip PR history and CI pipelines |
| `--pr-count` | `50` | Completed pull requests to read review comments from; `all` reads the whole history |

**Scope determines which phases run:**

| Scope | Config (P2) | Code (P3) | Docs (P4) | PRs + CI (P5) |
|-------|-------------|-----------|-----------|----------------|
| `full` | Yes | Yes | Yes | Yes |
| `quick` | Yes | No | No | No |
| `<group>` | Configs bearing on the group | Files its filter names | Yes | Yes |
| `<folder of the project's own>` | Relevant configs | Files matching the folder's subject | Yes | Yes |

Any other `--scope` value is refused in Phase 1, before any scan, naming the valid values.

---

## Phase Configuration

| Phase | Subject | activeForm |
|-------|---------|------------|
| 1 | Plan discovery and collect PR comments | Collecting PR review comments |
| 2 | Analyze configuration files | Analyzing configuration files |
| 3 | Mine code patterns | Mining code patterns |
| 4 | Extract documentation standards | Extracting documentation standards |
| 5 | Mine PR reviews and CI | Mining PR reviews and CI |
| 6 | Aggregate & deduplicate findings | Aggregating findings |
| 7 | Review findings with user | Reviewing findings |
| 8 | Apply approved standards and lessons | Applying standards |
| 9 | Generate summary report | Generating summary |

**Task Tracking**: At start of Phase 1, use `TaskCreate` for all phases above (pending). Set dependencies: Phases 2-5 blocked by Phase 1 (they run in parallel after planning). Phase 6 blocked by Phases 2-5. Phases 7-9 sequential. At each phase start: `TaskUpdate` to `in_progress`. At each phase end: `TaskUpdate` to `completed`. For phases skipped due to scope (e.g., Phases 3-4 when `--scope=quick`), mark `completed` with `metadata: {skipped: true, reason: "scope=quick"}`.

---

## Execution Workflow

### Phase 1: Planning, Initialization and PR Collection

1. **Parse options** from command arguments. Without `--area`, read `area` from `.midas/config.yml`
2. **Check prerequisites**: Verify `.midas/docs/` exists. If not, ask once — "Set up Agentic Midas first? (runs the setup, then this)": "Set it up (Recommended)" runs `agentic-midas:init` with the Skill tool, which ends by running a full discovery; "Not now" stops here, and so does any other answer
2.5. **Read the groups** with `node <plugin root>/skills/docs-manager/scripts/standards.mjs groups` from the project root, the plugin root two levels above this skill's base directory, as a command of its own. Its `groups` list (each id, title and filter) and the `custom` entries of its `present` list are the group list; step 3 adds the inherited folders. A `--scope` that is neither `full`, `quick`, one of those groups nor one of those folders stops here, naming the valid values. A failure of the call stops discovery with its message.
3. **Read existing standards** from `.midas/docs/INDEX.md` to identify updates vs creates and avoid duplicates, and `.midas/docs/knowledge/review-lessons/` (if any); Phase 6 reads the rules of the files a finding lands in, to find the ones it contradicts. Then run `node ${CLAUDE_PLUGIN_ROOT}/scripts/midas-standards.mjs` (the **Standards cascade** section of `../../reference/midas-paths.md`). Its standards with a `layer` other than `repo` are the **inherited** ones: the home repo's rules for every repo and for this repo's stack. Read them and keep their keys (`<category>/<name>.md`); they count as existing guidance from here on, and each key's category the group table lacks joins the group list as a folder of the project's own. Show its `warnings` once. Without a home it lists the repo layer only, and nothing is inherited.
4. **Check the external sources** — unless `--skip-external` is set or the scope is `quick` — with `node <base directory>/scripts/external-sources.mjs` from the project root (this skill's base directory, as an absolute path). Its JSON says whether pull requests can be read (`pull_requests`, with the reason: an Azure DevOps `origin` and a signed-in `az`), the Azure DevOps `org`, `project` and `repo` parsed from `origin` (`azure_devops`), and whether the CI and hooks scan has anything to read (`scan`: CI configuration, Azure Pipelines included, or pre-commit hooks). A missing or signed-out `az`, or a remote elsewhere, is a reported state, not an error. With `scan` false, the CI scan is skipped; with pull requests unreadable, PR mining is; Phase 9 names each with its reason. The base branch follows `../../reference/work-items.md` (`BigChange` → `WebRelease2`, otherwise `origin/HEAD`)
5. **Print the plan as one progress line** — scope, area, sources, PR count, a skipped source with its reason — and go on: the user asked for the discovery, so there is nothing to confirm. Only with `--pr-count=all` or over 200, ask once first: say how many PRs that is (`git rev-list --count --first-parent --grep="^Merged PR" origin/<base> -- <area paths>`) and that mining takes one subagent per ~300 comments
6. **Create the output directory** — Run `node <plugin root>/skills/workflow-engine/scripts/workflow.mjs scratch-dir --for=standards-discover` from the project root, as a command of its own. It makes a fresh directory under the project's `.midas/scratch/`, which git ignores, and prints its absolute path: store that path exactly as printed, as `{tmpdir}`. The files in it are read back, so it is never the system temp directory: a read outside the project can stop the run for a permission prompt
7. **Collect the PR comments** when pull requests are readable (not with `--skip-external` or scope `quick`), with the script in this skill's base directory, run from the repo root with `timeout: 600000`:
   ```bash
   bash <base directory>/scripts/collect-pr-comments.sh <org> <project> <repo> <base> <pr_count> {tmpdir}/prs [area paths...]
   ```
   Fetching takes about 0.3 s per PR (8 in parallel): over ~1500 PRs, run it with `run_in_background` and wait for it to finish. It prints `stats.json`: PRs read, PRs failed, PRs with human review comments, comments, batches, date range. If it fails on access (`TF401019`) or cannot run (no bash or `python3`), skip PR mining and say so. Exit code 2 means the base branch has no `Merged PR <id>` squash subjects: fall back to `az repos pr list --status completed --target-branch <base> --top <n> --query "[].[pullRequestId,closedDate,title]" -o tsv` into `{tmpdir}/prs/pr-ids.tsv` and rerun the script's fetch part by hand, or skip PRs

---

### Phase 2-5: Parallel Discovery

Launch all applicable subagents in one message so they run in parallel.

**Step 1: Determine which phases to run** based on scope, flags and the external sources check.

**Step 1.5: Output files** — Each subagent writes its results to a dedicated file in `{tmpdir}` (made in Phase 1): `{tmpdir}/config.yml`, `{tmpdir}/code.yml`, `{tmpdir}/docs.yml`, `{tmpdir}/external.yml`, and one `{tmpdir}/pr-batch-NN.yml` per batch.

**Step 2: Name the phase briefs**

Each phase's brief is a template under this skill's base directory: which source to scan, what to look for, the sampling bounds, the confidence range and the YAML schema the aggregation step depends on. Name each by its absolute path — never `cd` into the skill, since every later command, the engine's included, would then run from there instead of the project root. This session does not read, fill in or condense a brief: the scanner reads it itself, so nothing in it is lost on the way.

| Phase | Condition | Brief | Subagents |
|-------|-----------|-------|-----------|
| 2: Config Analysis | Always | `references/config-analyzer-prompt.md` | 1 |
| 3: Code Patterns | scope != `quick` | `references/code-pattern-prompt.md` | 1 |
| 4: Documentation | scope != `quick` | `references/docs-extractor-prompt.md` | 1 |
| 5: CI and hooks | `--skip-external` not set, scope != `quick`, and the external sources check's `scan` is true | `references/external-analyzer-prompt.md` | 1 |
| 5: PR reviews | comments collected in Phase 1 | `references/pr-batch-miner-prompt.md` | 1 per `{tmpdir}/prs/batches/batch-NN.jsonl` |

**Step 3: Launch subagents in parallel** — Use the Agent tool with `subagent_type: agentic-midas:standards-scanner` for each phase and each PR batch. Its prompt is these lines, each filled in, and no part of the brief itself — never pasted, reworded or summed up:
- `brief:` the phase brief's absolute path
- `project_root:` the project root's absolute path
- `output_file:` the phase's file in `{tmpdir}`
- `scope:` the discovery scope, and `confidence:` the threshold
- `groups:` the group list, each table group as `<id> (<title>)` and each folder of the project's own (inherited ones included) by name, comma-separated
- `files:` for a group scope, that group's filter joined with `; `, sent to the config and code scanners only; omitted for `full`, `quick`, `global` (empty filter) and a folder of the project's own. The docs, CI and PR scanners never get a `files:` line
- `area:` the area paths, for the config, code and CI scanners; omitted for the whole repo
- `checker:` the absolute path of `scripts/check-findings.mjs` under this skill's base directory, which the scanner runs on its file
- for each PR batch only: `batch_file:` the batch's absolute path, `batch_number:`, `org:`, `project:`, `repo:`, and `existing_guidance:` the absolute paths of the CLAUDE.md files, `.claude/rules/**`, the `.midas/docs/` files and the inherited standards

No scanner gets a `pr_count:` or `github:` line: the CI brief reads no pull requests, and each PR batch reads only its batch file. A brief's placeholders take the line of the same name.

The scanner carries the rest itself — read-only, absolute paths, one file written. Each call carries the model and effort `node ${CLAUDE_PLUGIN_ROOT}/skills/workflow-engine/scripts/workflow.mjs dispatch-model --agent=agentic-midas:standards-scanner --host=claude` prints once just before the launch, run as a command of its own (`../workflow-engine/references/verbs.md` § *Model and effort on every agent call*; likewise for the `docs-operator` call below). With more than 8 PR batches, launch the first 8 with the other phases and the rest as they finish.

Every applicable phase is a subagent of its own, whatever the size of the repository: a small repository, one commit or no linter config is no reason to run a phase's discovery in this session or to write its file yourself. The phases read different sources than this session has in view, which is what makes their findings worth scoring.

**Step 4: Wait** for ALL subagents to complete, then check each output file with `node <checker> <file>` — one command per file — and read each one that passes using the Read tool to collect findings (and, from the PR batch files, lessons). The checker needs only Node; never check a file with `python` or an inline script of your own. A phase or batch whose file is missing or fails the check did not run: dispatch it once more, and report it as not run if it is still missing or failing.

**Step 5: Display progress** — Show count of findings per phase, the PR stats (PRs read, with review comments, comments, date range) and the patterns and lessons found per batch.

---

### Phase 6: Aggregation & Deduplication

**Print** the confidence scoring methodology, as Step 2.5 runs a command, never with the read tool: `node <plugin root>/skills/workflow-engine/scripts/workflow.mjs reference --at="skills/standards-discover/references/aggregation-strategy.md"`.

1. **Merge the PR patterns** across batches first (union of PR ids — the PR count decides the score; a pattern in one PR only becomes a lesson)
2. **Combine** all findings from Phases 2-5
3. **Deduplicate** by grouping on `category + standard_name` — merge evidence and sources
4. **Calculate final confidence** using multi-factor scoring from the reference
5. **Compare with the inherited standards** (Phase 1 step 3):
   - *Already covered* → drop it, or keep only what this repo adds (a detail, an example, a PR showing how it's applied), written as an addition, not a copy.
   - *This repo does it differently* → a conflict with the inherited file as side A (step 6).
   - *Would land on an inherited key* (same `<category>/<name>.md`) → name the file so it sits beside the inherited one, unless the user picks a replacement (Phase 7).
   - *Holds beyond this repo* (generic, no path or module of this repo in its evidence) → also mark it **for the home**: Phase 9 lists it as a candidate for the shared layers.
6. **Detect conflicts** — flag contradictory standards (e.g., the contributing guide asks for default exports while the code uses named exports throughout)
   - **Against the standards already written.** Read the rules in each existing standards file a finding lands in, this repo's own and the inherited ones. A finding that says the opposite of a rule there is a conflict too, even with no second finding against it: "Use plural nouns for resources" in `backend/api.md` against discovered singular resource paths (`/user/{id}`) is one. Writing the finding beside the rule, or merging it in, would leave two rules that cannot both hold, and nothing later reports them.
7. **Categorize** into High (>= 80%), Medium (60-79%), Low (< 60%)
8. **Filter** by `--confidence` threshold
9. **Merge the lessons** across batches, drop those a standard or existing guidance now covers, and group them by module and topic (the reference's *Lessons*)
10. **Write the list once**, as `{tmpdir}/findings.yml`: every finding after the merge, numbered, each with its tier — high, medium, conflict or below the threshold, exactly one — its plain name, what it says and its sources, and a finding marked for the home says so. The lessons follow under their own `lessons:` key, never counted as findings. This list is the one count from here to the close: every number Phases 7 to 9 print is read from it, never recounted from memory, and nothing is asked, written or reported that it does not hold.

A finding merged into another at the dedupe, or dropped because an inherited standard covers it, is said once, in Phase 7's count line, and never again.

---

### Phase 7: User Review & Approval

Print one line of counts from the list, then ask: "14 raw findings, 3 merged into others, 2 covered by inherited standards — 2 high, 7 medium, 2 conflicts, 0 below the threshold; 23 lessons in 5 modules" (the merge and inherited clauses only when there are some). The counts split the findings once: a finding in a conflict counts as a conflict only, never also as high or medium, and each count is the number of findings asked or listed under it — the high question lists exactly the N it names, the medium pages ask every medium finding, the conflict pages every conflict, and Phase 9 lists every finding below the threshold. A count with nothing asked or listed under it is wrong: correct the count before asking. Each entry of the list is asked as one question, never split into two or merged with another, and nothing is asked that the list does not hold; a question that names its place counts against the list ("Medium 3 of 7", the total the count line printed, plus the high ones when the user chose to go through them). Each answer is recorded against its entry in the list, an accepted change keeping the entry's number. Every question carries its own findings — never a table above it for the question to point at. Name each standard in plain words, never as `category/file` alone.

- **High confidence (>= 80%)**: one question — "Apply these N standards?" with one line each in the question (what the standard says, in a few words). "Apply all N (Recommended)" / "Go through them". Going through them uses the medium-confidence pages below.

- **Medium confidence (60-79%)**: pages of up to four findings, one question per finding: what the standard says, its evidence in a line (where it was seen, how often) and its sources. Options "Accept (Recommended)" when the evidence is consistent, "Accept with a change" (the change is the follow-up answer), "Skip", and "Skip the rest" — this finding and every one not yet asked, so a long list never has to be walked to its end.
<!-- rich-picker -->
  Each Accept option's preview shows the standard as it would be written, with its preferred and avoided examples.
<!-- /rich-picker -->
<!-- plain-picker
  A page is one form of up to four properties, each `"type": "string"` — the question tool refuses a property without its type — and a choice of its options: `oneOf` entries of `const` (the option's id) and `title` (its label, "(Recommended)" on the recommended one), never a bare `enum` of ids; the standard's rule, its evidence and its examples go in each property's description, since the form shows labels only.
-->

- **Below the threshold**: not asked. The summary report (Phase 9) lists them so a later run with a lower `--confidence` can pick them up.

- **Conflicts**: pages of up to four, one question per conflict, both sides in the question with their evidence and sources. The better-evidenced side is recommended, its reason in its description; the other side and "Skip" are the remaining options, and a custom rule is the Other answer.
  - A conflict with a rule this repo already wrote asks which rule holds. One side is the written rule — its file and its heading — and the other the discovered one with its evidence. The options are "Use the discovered rule" (it replaces the written one), "Keep the written rule" (the finding is dropped) and "Skip" (both stay as they are, and Phase 9 lists the pair as unsettled). A rule the project wrote itself is recommended over a pattern seen in a few files; strong, consistent evidence from the code and PR reviews can outweigh it.
  - A conflict with an inherited rule names the inherited file and its layer (home `all/` or home `<stack>/`). The options are "Keep the inherited rule" (recommended unless the evidence is strong; the finding is dropped), "Add this repo's rule in its own file", "Replace the inherited file for this repo" (a file at the same key) and "Exclude it here" (its key goes to `standards_exclude`); a skip is the Other answer, and Phase 9 lists the pair as unsettled.
  - A conflict is never decided without asking, `--auto-apply` included.

If `--auto-apply` is set, automatically approve findings with confidence >= 90% and only ask about the rest.

**Lessons**: after the findings, show a table per module (`| # | Topic | Lesson | PRs | Outcome |`), newest first. Lessons are many and individually small, so ask once, the count per module in the question: "Write all (Recommended)", "Choose modules" (then ask which), or "Skip". Rejected-outcome lessons are shown marked "team decided against" and written only with the rest.

---

### Phase 8: Application

Write standard and lesson files through the docs-operator subagent rather than Write/Edit, so INDEX.md stays consistent with the files.

1. **Prepare content** for every approved standard, and for every conflict with a written rule settled for the discovered side, the replacement: the written rule's section rewritten as the discovered rule, never a second section beside it — standard name, description, examples (preferred/avoid), rationale from evidence, and its sources: PR comments as links (`https://dev.azure.com/<org>/<project>/_git/<repo>/pullrequest/<id>`, at most three), ADRs as their repo path. Format each as a `###` heading with a 1-10 line description (excluding code snippets); group related standards into one topic file; add brief code examples only where they clarify. A rule cites at most one example path — never an inventory of call sites or a date. Note create vs update for each target file; a finding's target folder is the group it landed in, and the docs operator creates the folder when it is absent, and prefer a new topic file (or a sub-folder for a topic with several) over appending to a file already past about 12 KB or 15 rules. A rule already written is replaced or removed only through a conflict the user settled for the discovered side. A finding that overlaps one without contradicting it is written beside it, or added to it with its heading and its text kept; it is never folded into a new section that takes the written one's place. A finding with `already_documented` and nothing added is not written: INDEX.md links its file.
2. **Inherited conflicts** as the user settled them: "own file" is a new file beside the inherited one; "replace for this repo" is a file at the inherited key that starts as a copy of the inherited file — a file at the same key replaces the inherited one whole, so its other rules are kept — with the settled rule changed; "exclude it here" adds the key to `standards_exclude` in the repo's `.midas/config.yml`, with the Edit tool. Nothing is ever written to the home repo.
3. **Prepare the approved lessons** as one file per module: `.midas/docs/knowledge/review-lessons/<module>.md`, sections per topic, each lesson a bullet with its paths, date and PR links. Merge into an existing file: keep its lessons, replace one only when a newer PR contradicts it (say so in the bullet).
4. **Invoke the `docs-operator` subagent once** via Agent tool (subagent_type: `agentic-midas:docs-operator`, model and effort from `node ${CLAUDE_PLUGIN_ROOT}/skills/workflow-engine/scripts/workflow.mjs dispatch-model --agent=agentic-midas:docs-operator --host=claude`, run just before) with all prepared standards and lessons, instructing it to apply each create/update — adding to existing content, every section the call does not name for replacement kept as it is, and naming each written rule a settled conflict replaces — then refresh INDEX.md with every written path as changed — `check` is `<plugin root>/skills/docs-manager/scripts/docs-check.mjs`, the plugin root two levels above this skill's base directory, as an absolute path. It does not edit CLAUDE.md.

Display the application summary in findings, read from the list: "N findings applied, in F files (c created, u updated); L lessons in M module files". A finding added to a rule already written is still one applied finding. An approved finding that was not written is named here, once, with the reason, and counted as not applied.

---

### Phase 9: Summary Report

Display final results. Every count is read from the list, and the counts add up to the count line's total: applied, skipped, below the threshold, and conflicts settled or left unsettled. Nothing merged or dropped is said again here; it was said where it happened.
- Sources analyzed (config files, code files sampled, docs parsed, PRs read with review comments, comments and date range, pipelines read), and each source skipped with its reason — no `az`, `az` not signed in, a remote outside Azure DevOps, the collection script unable to run, nothing external to read
- Findings applied, by group; lessons written, by module
- Findings skipped (user declined, or skipped with the rest) and below the threshold, each named
- Conflicts with written or inherited rules: each settled one, with the rule that now holds, and each skipped one, both rules named with their files, for the user to settle
- **Candidates for the home**: the findings marked for the home in Phase 6, each with its evidence and the layer it fits (`all/` when it holds in every repo, `<stack>/` when in every repo of the stack). Nothing is written there: say that a shared standard is added by a pull request to the home repo
- Next steps: review `.midas/docs/standards/` and `knowledge/`, commit them if the docs are shared, re-run after a batch of PRs. When few PRs had review comments, suggest a larger `--pr-count` or a wider `--area`. The raw comments stay in `{tmpdir}/prs/pr-comments.jsonl` (git ignores the scratch folder): say where

---

## Error Handling

| Situation | Strategy |
|-----------|----------|
| `.midas/docs/` missing | Ask "Set up Agentic Midas first?" (Phase 1); stop if declined |
| `az` missing or signed out, or no access (`TF401019`) | Not an error: the external sources check reports it, PR mining is skipped, and the summary names the skipped source |
| Some PRs fail to fetch | The stats count them (`prs_failed`); continue with the rest |
| A remote that isn't Azure DevOps | PR mining is skipped and named; the CI and hooks scan still runs |
| Config file parse error | Skip that file, log warning, continue |
| No standards found | Suggest lowering threshold, another scope or another `--area` |
| docs-operator fails | Ask with the cause in the question: "Retry (Recommended)" / "Skip these standards" |
| docs-operator returns `decisions_needed` | Ask each in the same form, then call it again with the answers |
| Subagent returns empty | Note in report, proceed with available findings |

---

## Integration

| Integrates With | How |
|-----------------|-----|
| `docs-manager` skill | Creates/updates standard files, refreshes INDEX.md |
| `implementation-plan-executor` skill | Discovered standards immediately available via INDEX.md |
| `standards-update` command | Complementary: discover = automated bulk, update = manual single |

---

## Examples

```bash
/agentic-midas:standards-discover                                   # full, area from .midas/config.yml
/agentic-midas:standards-discover --pr-count=all                    # every merged PR, mined in batches
/agentic-midas:standards-discover --area=BigWeb/js/2.0 --pr-count=100
/agentic-midas:standards-discover --scope=testing
/agentic-midas:standards-discover --scope=quick                     # config files only
/agentic-midas:standards-discover --confidence=80 --auto-apply
/agentic-midas:standards-discover --skip-external                   # no PR history, no pipelines
```
