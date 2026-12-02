---
name: standards-update
description: Update or create project standards, or record project knowledge (a decision, a fact about the system) in a project document, from conversation context, an explicit description, or the standard candidates a finished workflow run handed over
argument-hint: "[standard, convention or project fact] [--from=PATH] [--refresh-index]"
---

# Update Project Standards

Update or create standards in `.midas/docs/standards/` based on conversation context, a provided description or the candidates finished workflow runs filed in the project's candidate store, `.midas/standard-candidates/` — or, when the knowledge is a decision or a fact about the system rather than a way of writing code, record it in a project document under `.midas/docs/project/`. What makes a good candidate and where one belongs is described once, in docs-manager's standard candidates reference, `<plugin root>/skills/docs-manager/references/standard-candidates.md` § *What a candidate is*, *How one is written*, *Where one belongs* and *Offered, not recommended*, the plugin root two levels above this skill's base directory; print those sections before Phase 1, and the project's own wording in its `CLAUDE.md` block or at the top of INDEX.md over it. Automatically detects the best-matching category and file. Works with every folder under `standards/` — this plugin bundles no baseline standards, so every one is the project's own — with sub-folders as groups within them; it also splits a file that has outgrown its size guidance and refreshes the documentation index.

Every write goes through the `docs-operator` subagent, which preloads docs-manager. Each call that changes documents names the docs index check for it: `check` is `<plugin root>/skills/docs-manager/scripts/docs-check.mjs`, the plugin root being two levels above this skill's base directory, written as an absolute path.

## Usage

```bash
/agentic-midas:standards-update                                    # Detect from conversation (a run's close included), else offer the latest run's candidates
/agentic-midas:standards-update "always use React.memo for lists"  # From description
/agentic-midas:standards-update --from=/path/to/other-project      # Sync from another project
/agentic-midas:standards-update "split standards/backend/storage.md" # Split a file past its size guidance
/agentic-midas:standards-update --refresh-index                    # Bring INDEX.md back in shape
```

---

## Mode: Refresh the Index (`--refresh-index`)

For a project whose INDEX.md has grown long, been hand-edited or been merged badly — one command, run once, by the operator or for them.

1. Invoke `docs-operator` via Agent tool (subagent_type: `agentic-midas:docs-operator`, model and effort from `node ${CLAUDE_PLUGIN_ROOT}/skills/workflow-engine/scripts/workflow.mjs dispatch-model --agent=agentic-midas:docs-operator --host=claude`, run just before — `../workflow-engine/references/verbs.md` § *Model and effort on every agent call*, for every `docs-operator` call here):
   > "Refresh INDEX.md with reshape. Check: [check path]. Rewrite every entry the check warns on and every structural failure, keep the entries that already follow the rules, bring the layout to the template, and return the check's result."
2. Show what changed — entries rewritten, added and removed — and the check's result: no failures, and any warnings left. A `standards-file-over-guide` warning names a file to split: offer `/agentic-midas:standards-update "split <path>"` for each, and never split one here.

No document other than INDEX.md is touched in this mode.

---

## Mode: Sync from External Project (`--from=PATH`)

When `--from=PATH` is provided, the skill switches to **sync mode** — importing standards from another project's `.midas/docs/standards/` into the current project. This bypasses Phases 1-3 and uses a dedicated flow.

### SYNC STEP 1: Validate Source

1. Resolve the path (absolute or relative to cwd)
2. Check `PATH/.midas/docs/standards/` exists. If not, inform the user and stop.
3. Check `.midas/docs/standards/` exists in the current project. If not, follow § Prerequisites.

### SYNC STEP 2: Analyze Differences

1. Scan source project's `standards/*/` — list all categories and files
2. Scan current project's `standards/*/` — list all categories and files
3. For each source file, compare against the local counterpart:
   - **Missing locally**: Category or file doesn't exist in the current project
   - **Differs**: Both exist but content differs (read and compare)
   - **Identical**: No action needed
4. Ask once with AskUserQuestion, the counts and the files named in the question by what they cover ("3 new: API errors, React components, test naming; 2 changed: validation, CSS"):
   - "All new and changed (Recommended)"
   - "New only" — leaves the local versions of the changed files as they are
   - "Choose individually" — then a multi-select of the files, each labeled by what it covers with its category in the description, none marked recommended

### SYNC STEP 3: Apply Selected Standards

For each selected standard:
- **Missing locally**: Copy the file from source. Create category directory if needed.
- **Differs**: AskUserQuestion per file — up to four files to a page — the diff summary in the question ("Validation standards: the source adds 2 rules (email format, max lengths) and words 1 differently"):
  - "Merge new sections (Recommended): keeps your edits" — append the source's `###` sections that don't exist locally
  - "Replace with the source version" — overwrites the local file
  - "Skip" — leave the local file unchanged

### SYNC STEP 4: Refresh INDEX.md

Invoke `docs-operator` subagent via Agent tool (subagent_type: `agentic-midas:docs-operator`, model and effort from `node ${CLAUDE_PLUGIN_ROOT}/skills/workflow-engine/scripts/workflow.mjs dispatch-model --agent=agentic-midas:docs-operator --host=claude`, run just before):
> "Refresh INDEX.md. Changed: [the added and updated standards paths]. Check: [check path]. Verify CLAUDE.md integration."

Wait for docs-operator to complete, then immediately proceed to SYNC STEP 5.

### SYNC STEP 5: Summarize

Display: standards added, standards updated, standards skipped, and total count. Suggest reviewing the imported standards and committing.

---

## Mode: Conversation / Description (default)

When no mode flag (`--from`, `--refresh-index`) is provided, the skill uses the standard detect-and-update flow below.

---

## PHASE 1: Detect Standard

**Step 1: Gather input**
- **If the argument or the conversation asks to split a file**: go to § Splitting a Standards File instead.
- **How far back to scan**: about the last 50 messages, or back to the most recent workflow run's close when that is further. A run's close comes at the end of a long stretch of work and is where it hands its standard candidates over, so reaching it matters more than a fixed count; the count is guidance, not a limit.
- **If argument provided**: Use the description as primary input. Also scan the conversation for additional context, examples, or related conventions.
- **If no argument**: Scan the conversation for convention discussions. Look for patterns like "we should always...", "our convention is...", "prefer X over Y", "never use...", code examples showing patterns.
- **A workflow run's close in the scan** — a close that lists the run's standard candidates and names its task directory: those are that run's candidates, not conventions of the conversation. Take them through § Candidates from a Workflow Run with that task directory, so the ones already applied are dropped and each one written is recorded. Conventions the scan finds elsewhere in the conversation are offered beside them in the same flow, through Step 2 onward — not instead of them, and a convention that repeats a run's candidate is offered once, as the candidate.
- **If no argument and the conversation holds none** — a fresh session, typically right after a workflow run named this command under **Next**: go to § Candidates from a Workflow Run, which looks up the latest run.

**Step 2: Discover existing categories and files**

Scan `.midas/docs/standards/*/` to find all existing categories and standard files, and `.midas/docs/project/` for the project's own documents (a decision log, a glossary, an architecture note — any name), and find the project's contributor guide as *Where one belongs* in the standard candidates reference says. This determines what's available — whatever categories the project has.

**Step 3: Match to category and file**

Based on the topic detected, suggest the best-matching existing category and file. Consider:
- File names and their content (read existing files if topic is close)
- Whether the convention fits an existing file or needs a new one
- Whether it is a way of writing code (a standards file) or a decision or fact about the system (a project document)
- **A suggested destination** — a run's candidate's, or `(suggested: <destination>)` in the description — is the best match unless the file no longer exists

**Step 4: Confirm the target** — one AskUserQuestion, the convention in a few words in the question. This step is always asked: a suggested destination makes the recommended answer, never the answer. Several conventions handed over together — a run's chosen standard candidates — are confirmed together, a question each and up to four to a page, before any is written. When the best-matching file is already past its size guidance (about 12 KB or 15 `###` rules), the recommended answer is a new file beside it, named from the convention, the question saying the matched file is full; adding to that file stays an option.

- "Add it to the \<Category\> standards (\<file name\>)?" — "Yes (Recommended)" for the best match, up to two other candidate files by name with what each covers, and "New file" (its name and category the follow-up answer, or a new category). With no clear best match, the likeliest candidate is still offered first and recommended, the question saying why it is uncertain.
- For a project document the question names it instead — "Add it to the project's \<document\> (project/\<file name\>)?" — with the same options; a standards file stays among the alternatives, and a project document among a standard's when the knowledge reads as a decision or a fact.
- **If nothing detected** (no argument, no conversation context, no run's candidates) → ask the user to describe the convention, free text, with an example in the question

---

## PHASE 2: Determine Action

Check if the target file exists:
- **Exists** → update mode
- **Doesn't exist** → create mode (if new category, create the directory too)

A project document follows the same two modes; it is written in the document's own form — any Markdown, no `###`-per-rule shape and no frontmatter required.

No user prompt needed — just inform: "Updating existing standard: [name]" or "Creating new standard: [category/name]"

---

## PHASE 3: Gather Standard Content

### If updating

1. Read current content
2. Take what to add or change from the argument and the conversation. Ask only when they say nothing about it — free text, the file's current practices summarized in the question
3. Extract: new practices, modifications, removals, code examples

### If creating

1. Inform user of target path
2. Take the practices, examples and do's/don'ts from the argument and the conversation. Ask only for what they leave out — free text, what is already known stated in the question
3. Note where the convention came from (the conversation, a PR comment link, a file) — it goes in the standard's **Sources** line

---

## PHASE 4: Apply via docs-manager

> Each standard uses a `###` heading with 1-10 lines description (excluding code snippets). Multiple standards per topic file. A rule holds no inventory of call sites, no dates and no ticket references. A file past about 12 KB or 15 rules is split into topic files or a sub-folder (§ Splitting a Standards File).
>
> Wording, for a standard or a project document alike: the rule first, then the reason, then its scope; no exact counts, line numbers or identifiers that will go stale (*How one is written* in the standard candidates reference). A rule extending an existing one is merged into it, not added beside it.

**Invoke `docs-operator` subagent** via Agent tool (subagent_type: `agentic-midas:docs-operator`, model and effort from `node ${CLAUDE_PLUGIN_ROOT}/skills/workflow-engine/scripts/workflow.mjs dispatch-model --agent=agentic-midas:docs-operator --host=claude`, run just before) with context:

For **updates**:
> "Update documentation file: standards/[category]/[name].md. Current content: [content]. Add/change: [new conventions]. Integrate new practices, maintain markdown formatting, organize logically, preserve existing unless conflicts. Then refresh INDEX.md with this path as changed. Check: [check path]. Report the file's size and rule count against its guidance."

For a **project document**, the same calls with its `project/[name].md` path — the Update or Add Documentation File operation — adding the knowledge where it reads naturally in the document. The project's **contributor guide**, when it lives outside `.midas/docs/` (a `CONTRIBUTING.md` at the project root, or the guide the project's `CLAUDE.md` block names), takes the same Update call with that path and no INDEX.md refresh: the index maps `.midas/docs/` alone.

For **creates**:
> "Create documentation file: standards/[category]/[name].md. Category: [category]. Content: [conventions]. Create with proper markdown, organized sections, code examples. Then refresh INDEX.md with this path as changed. Check: [check path]. Verify CLAUDE.md integration."

Wait for docs-operator to complete, then immediately proceed to Phase 5.

---

## PHASE 5: Summarize

Display a summary: what was updated/created, practices added, and next steps (review, commit, share with team). If docs-operator reported a failure, say so. When the file is past its size guidance, say so and suggest `/agentic-midas:standards-update "split <path>"` — a warning, never a refusal.

---

## Candidates from a Workflow Run

A workflow run writes no standard. Its finalization files the consolidated candidates in the project's candidate store, `.midas/standard-candidates/` (*The run's candidates file* and *The candidate store* in the standard candidates reference), lists them in its close with its task directory, and names this command once; this is where they are applied — in the session the run closed in, or in a fresh one.

1. **Find them.** From a run's close in the conversation, run `node <plugin root>/skills/standards-update/scripts/candidates.mjs show --run=<task dir>` with the task directory the close names; in a fresh session, `node <plugin root>/skills/standards-update/scripts/candidates.mjs latest`. Either runs from the project root, the plugin root as above, reads the store — folding in run folders written before it, once — and prints the run (`run` — for `latest`, the most recent run with something left to apply), its candidates less the closed ones (applied, dismissed, merged or expired), each with its store `id` and `seen_in` (the runs that met it), the ones it found already held, its `attached` lessons (each an earlier run's candidate it met again, with that candidate's `state` and, while it is open, the `candidate` itself and its `dir`), the other runs that still hold some (`others`) and any file it could not read (`problems`). From a close whose candidates are all closed, say so and go on with the conversation's other conventions alone. With `run` null, a close's candidates are taken from the close as conventions of the conversation, the problem named; from `latest`, go back to *If nothing detected* in Phase 1.
2. **Merge likely duplicates first.** Runs on separate branches can file one lesson twice, each seen in one run. Compare the candidates about to be offered with each other and with the open queue (`node <plugin root>/skills/standards-update/scripts/candidates.mjs queue`), by hazard as *Consolidation* in the standard candidates reference matches them. When some teach one lesson, one AskUserQuestion before the offer names each group by its candidates' labels, with options "Merge them (Recommended)" — one candidate, the oldest, seen in all their runs — and "Keep them separate" — each offered on its own. Merging runs `node <plugin root>/skills/standards-update/scripts/candidates.mjs merge --into=<oldest id> --id=<id> …` once per group, then the lookup of step 1 again, so the offer reads the merged store. With no likely duplicate, ask nothing.
3. **Offer them** — one multi-select AskUserQuestion. The question names the run by its type and name, says how many candidates it offers, and, when `others` is not empty, that other runs hold candidates too (how many runs, named). Each candidate is an option — the run's own, then each open `candidate` of its `attached`, said to be seen again in this run: its `label` as the label; "seen in N runs" when `seen_in` holds more than one, then its destination and its evidence, as the description. Each `recommended` candidate is marked recommended, its description opening with its `reason`; the candidates are separate choices, so more than one may be. When none is, the question says no candidate has been seen in two runs yet or guards security or data loss. The script lists the recommended ones first and the ones with a `caught_by` last; a caught one is never recommended, and its description opens with "already caught by <check>". More than four candidates go in pages of four in the same call, each question counting its own out of the whole. The already-held ones are not offered; name them in the question with the rule that holds each. An unchosen candidate stays open in the store and is offered again next time, until it is dismissed or expires — seen in no second run within 30 days of its own (*Closing a candidate* in the standard candidates reference).
4. **Settle the rest** — only when the offer left a candidate unchosen: one AskUserQuestion, "Keep the N candidates you left for a later run, or dismiss them?", options "Keep them open (Recommended)" — offered again, and closed by time when no second run meets them — and "Dismiss them" — never offered again, recorded with the reason "declined when offered". Dismissing runs `node <plugin root>/skills/standards-update/scripts/candidates.mjs dismiss --id=<id> … --reason=<reason> --by=<name>` once, with every store id to dismiss, `<name>` the person's own as `git config user.name` prints it, else `unknown`. A person who asks, in the argument or the conversation, to dismiss a named candidate gets the same call with the reason they gave, and no question.
5. **Apply the chosen ones**, one after another, through Phase 1 Step 3 onward: the candidate line as the description and its `destination` as the suggested destination (for `extend`, the rule it extends) — the destination is asked in Step 4, never taken as given. Once a candidate has been written (Phase 4 succeeded), record it: `node <plugin root>/skills/standards-update/scripts/candidates.mjs applied --id=<id>` with its store id, an attached one's included, so it is not offered again. Recording it also closes every later run's attachment that names it. A candidate whose write failed is not recorded.
6. **Summarize** as Phase 5 does, for all of them together: which candidates were applied and which dismissed, which are left in that run and in the others, and, when the report's `closed.expired` is not zero, that that many candidates expired after 30 days without a second sighting.

---

## Splitting a Standards File

For a file past its size guidance, on request — the argument, the conversation, or an offer this skill made.

1. Read the file and group its `###` rules by topic into two to four new files, each named for its topic: in the same folder, or in a sub-folder named for the file when its topics belong together (`standards/backend/storage.md` → `standards/backend/storage/layout.md`, `standards/backend/storage/locking.md`).
2. **One AskUserQuestion**: the proposed split in the question — each new file with the rules it takes, a line each — offering "Split it this way (Recommended)" and "Keep it in one file". An answer through Other that renames or regroups is applied as typed.
3. Invoke `docs-operator`: "Move these rules, unchanged, into [new files]; delete [old file] once every rule has moved. Then refresh INDEX.md with the old and new paths as changed. Check: [check path]." Rules move word for word; a split edits no rule.
4. Summarize the new files, and name any reference to the old path elsewhere in the project for the user to update.

---

## Prerequisites

If `.midas/docs/` doesn't exist, ask once — "Set up Agentic Midas first? (runs the setup, then this)": "Set it up (Recommended)" runs `agentic-midas:init` with the Skill tool, then continues here; any other answer stops. This is the one rule for every mode.

docs-operator asks nothing: a choice it returns under `decisions_needed` is asked here, in the same form, and the operation is called again with the answer.
