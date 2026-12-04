---
name: implement
description: Implement a Midas work item (User Story, Bug or Enabler) end to end. Asks up front which steps the run needs (spec, plan, independent review, change summary page), checks the item and its designs, asks every open question instead of guessing, writes a spec and a plan for the user to approve when they are wanted, implements it in one sub-session per repo (in a worktree or the repo folder, so each repo's diff can be reviewed) following each repo's practices, raises every decision the item doesn't settle, verifies and reviews it, then pushes and opens pull requests after the user's go-ahead. Use when the user gives a user story, bug or enabler id or link to build, or invokes /implement. Re-running on an id resumes it.
argument-hint: "<user story, bug or enabler id or link>"
---

# Implement a Midas work item

Take a User Story, Bug or Enabler from ADO to pull requests, with the user deciding at every gate. The phases are **Item → Spec → Plan → Build → Review → PR**; Spec and Plan run only when the user wants them.

First read `../../reference/work-items.md`, relative to this skill's base directory. It holds the team defaults, the item templates, the doc and comment workflow, the rich-text rules, and how to name branches, commit and open PRs.

## The band and its gates

Record progress with `feature_status` (`mcp__agentic-midas__feature_status`, load it with ToolSearch if needed). It drives the band above the prompt: ticket link, phase tracker, spec, summary and PR links, one row per repo with branch and changes, a **Details** pane, and the decisions waiting.

**Only the user's band buttons pass the gates**:
- **Approve spec**, when the run has a spec;
- the go-ahead to build: **Approve plan**, or **Start build** when the plan is left out. Start build shows once the repos are recorded;
- **Commit & PR**.

The mod enforces them:
- `feature_status` refuses a phase past an unpassed gate.
- Edits under the workspace are refused before the go-ahead to build, except in `.midas/`.
- Edits in repos outside the plan are refused.
- Edits in a repo that sits on its base branch are refused.
- Edits in a repo that has a sub-session are refused here: send them to that session.
- `git commit`, `git push`, `az repos pr create` and ADO PR tools are refused before Commit & PR. The user reviews the uncommitted changes first.
- Commands that could throw away uncommitted work are refused for you and your subagents: `git stash`, `git reset --hard`, `git checkout -- …` or `.`, `git restore`, `git clean -f`, `git push --force`, `git branch -D`. `rm -r` inside the workspace is put to the user.

Don't work around a refusal. Tell the user what it is waiting for.

While a run is in progress, the mod adds a reminder of it to every system prompt. If this skill's instructions are no longer in your context (after compaction, for example), invoke the skill again with the id before going on.

**Every doc and page opens with `## TL;DR`**: at most 5 lines on what it concludes or delivers, not how. Questions waiting for the user follow under `## Open questions`, each one a question; leave that section out when it is empty.

**Short beats complete.** The user reads every word of the spec and plan before approving them. Write what changes a decision; leave out what the code, the item or a test will say anyway.

Send `feature_status` the `id` plus whatever changed. Lists replace whole. Keep it true: the user steers by the band. Record in `decisions` only choices that change what users see, or that the user made. Internal choices that follow an existing pattern stay out of the band.

## 0. Start or resume

Take the id from `$ARGUMENTS`: digits, `#123`, `AB#123`, or a link with `_workitems/edit/<id>` or `?workitem=<id>`. Call `feature_status` with just the `id`. Once you have the item's title (saved or loaded), name the session as the reference's **Session title** says, with the label `Implement`.
- **Saved state comes back:** say in one line where it stands, and carry on from its phase with the steps it records (`skip` lists those left out). Read the spec doc since your last rev first. Repos with a `session` have their sub-session there: check it with `get_session` before sending it work.
- **Nothing saved:** call it with `id`, `title` and `root`. `root` is the absolute path of the folder holding the repos, normally the session's working directory.

## 1. Item

1. Load the item (`wit_work_item` get, expand Relations), its comments, its parent's title, and its attachments. Collect design links from its fields: Figma, Zeplin, prototypes, screenshots. Then move it into work as the reference's **Starting work** says.
2. This skill takes **User Stories**, **Bugs** and **Enablers**. For an Epic or Feature, say that `/plan-epic` splits it into items, and stop. For other types, say so and stop.
3. If the item is weak, offer to refine it first with the `/refine-item` flow, then come back. Weak means:
   - a User Story with no acceptance criteria, criteria that can't be tested, or no clear user or value;
   - a Bug with no repro steps or no expectation of fix. For a bug nobody has triaged yet (state `New`), offer `/triage-bug` first;
   - an Enabler with no success criteria.
4. Ask in **one** message, with AskUserQuestion:
   - **The steps, first** (multiSelect). The item check, Build, the user's review of the diffs and Commit & PR always run; say so in the question. The options:
     - **Spec**: a behaviour doc with acceptance criteria and an audit, for the user to approve;
     - **Plan**: how it works, changes per repo and anything new, with an audit, for the user to approve;
     - **Independent review**: a reviewer in fresh context checks every criterion against the diffs;
     - **Change summary page**: a page with the diagrams, the criteria map and how to test.

     Mark the ones you recommend `(Recommended)`, and say why in a few words:
     - a User Story: all four;
     - a Bug: Plan when the fix spans repos or changes data, and Independent review. No spec: the repro steps and expectation of fix already are one;
     - an Enabler: Plan and Independent review; a spec only when users will see a change;
     - a change of a few files in one repo: Independent review only.
   - for a prototype or design, if none was found, or whether the ones found are current. Leave this out for a Bug or Enabler that changes nothing users see;
   - every question about behaviour the item leaves open.

   **Never guess functionality.** Whatever stays unknown becomes an Open question in the spec or, with the spec left out, a decision waiting in the band.
5. Record the steps the user didn't pick with `feature_status` `skip` (`spec`, `plan`, `reviewer`, `summary`).
6. **The spec left out:** the item's own criteria are the run's criteria: the story's acceptance criteria, or the enabler's success criteria. For a bug, write "<the expectation of fix> happens instead of <what happens now>", plus one criterion per repro path that must stop failing. Record them as `ac`, each `todo`, and the user's answers as decisions with `by: "user"`. Then go to Plan or, with the plan left out too, to **Without a plan**.

## 2. Spec

Only when the run has a spec.

1. Write the spec as a Claude Doc named `AB#<id> spec: <title>`, following the reference's doc rules. **It describes behaviour only**: what a user does and sees. No code, classes, endpoints, tables, retries, locks or other mechanisms. Aim for one screen: it is the item made precise, not a longer item.
   ```
   ## TL;DR                 at most 3 lines: what the user gets; link to AB#<id>
   ## Behaviour             numbered steps of what the user does and sees, including what they see when it fails; link the design a step follows
   ## Acceptance criteria   AC1, AC2, … plain testable statements, never Given/When/Then (see the reference)
   ## Open questions        leave out when empty
   ## Out of scope          only what the item doesn't already exclude; leave out when empty
   ```
   - **The criteria are the item's own**, made testable: keep their count close to the item's. Add one only for an answer the user gave. Split or reword one only when a test couldn't prove it as written.
   - For a **Bug**, Behaviour is the repro steps, what happens now and what should happen. For an **Enabler**, it is what changes for users or for the team, if anything.
   - **Robustness is not behaviour.** Concurrent requests, double clicks, retries, timeouts, partial failures and other services being down get no steps or criteria unless the item asks for them. The plan covers them under Risks, with the simplest handling.
   - A decision the user made goes into the step or criterion it shapes, not into a section of its own.
2. Open the doc, then call `feature_status` with `phase: "spec"`, the `specUrl`, and `ac` (one `todo` per criterion).
3. **Audit the spec.** Spawn the `agentic-midas:spec-auditor` agent (fresh context) in **spec mode** with the spec text and the id. Post each finding as a doc comment anchored on its `quote`, worst first, with its severity, the finding and the ask. In chat, one line: how many findings, how many high, and that **Action comments** applies them.
4. Work through the doc as the reference says. Keep `ac` in step with the doc's criteria. After big changes, audit again.
5. When Open questions is empty and no high audit finding is unresolved, tell the user to press **Approve spec**.
6. On **"Spec approved."**: go to Plan or, with the plan left out, to **Without a plan**. Leave the item as its author wrote it: don't write the criteria back. If the spec differs from the item in a way the team should know, say so in chat.

## 3. Plan

1. Explore read-only. Look at the repos the change touches, each repo's CLAUDE.md and conventions, and the closest existing feature to copy its patterns. For a Bug, find the root cause with file and line evidence. Find what already exists that the change can use: endpoints, tables, components, activity and events. **Reuse beats new**: add a table, column, endpoint, message, service or package only when nothing existing can do the job. Subagents can explore in parallel.
2. Add `## Plan` to the end of the spec doc. With the spec left out, write it as its own Claude Doc named `AB#<id> plan: <title>` and send its link as `specUrl`. The user approves the shape of the change, not its steps:
   ```
   ### TL;DR              at most 3 lines
   ### How it works       one or two diagrams
   ### Changes per repo   per repo: name, base branch, at most 6 bullets
   ### New things         table: what · kind · repo · why nothing existing does it
   ### Decisions          only those waiting, each with options and your recommendation
   ### Risks              at most 3, each with the simplest way to handle it
   ```
   - **How it works:** draw the main user action end to end, the way the change summary's diagrams do: which components talk, in order, and where data is checked, stored or refused. Use the real component names and show the failure paths. For a Bug, draw the broken flow and mark where the fix goes. Add a second diagram only for a second flow: who reads the result, or the states of data the change adds. Draw each one in the doc as the docs connector's diagram topic says, with one sentence under it. Also write each as a Mermaid `sequenceDiagram` or `flowchart` of at most 25 lines to `<root>/.midas/<id>/diagrams.md`: the PR descriptions show them as images.
   - **New things** lists every new table, column, endpoint, message, package, page or component, with the existing thing you checked and why it can't do the job. An empty table is a good plan.
   - Check the data lifecycle without printing it: for each piece of data the change adds or changes, can a user create, see, change and remove it where the item expects? Put only the gaps in the plan, as a change or a Decision.
   - Contracts in detail, the order of work and the tests per criterion go in the sub-session briefs, not in the plan.
3. Call `feature_status` with `phase: "plan"`, the `repos` (`name`, absolute `path`, `base`), and the open decisions (`question` only).
4. **Audit the plan.** Spawn the `agentic-midas:spec-auditor` agent (fresh context) in **plan mode** with the spec text (or the item's criteria), the plan text, the id and the workspace root. Post its findings as doc comments and work through them as in Spec. In chat, one line.
5. Ask the decisions (AskUserQuestion, batched), and record each `choice` with `by: "user"`. Then tell the user to press **Approve plan**.
6. On **"Plan approved. Start building."**: go to Build.

### Without a plan

1. Explore read-only as in Plan step 1, just enough to know the repos, the pattern to copy and, for a Bug, the root cause.
2. Call `feature_status` with the `repos` (`name`, absolute `path`, `base`) and any decision waiting (`question` only). Ask the decisions with AskUserQuestion.
3. In chat, at most 6 lines: per repo, its base branch and what changes there, and anything new it would add. Then tell the user to press **Start build**.
4. On **"Start building."**: go to Build.

## 4. Build

The code changes run in **sub-sessions**, one per planned repo, each opened in that repo's own folder. Each folder is a git checkout, so the user sees the repo's changes in that session's diff pane and can review and comment there. This session orchestrates: it doesn't edit the repos itself, and the mod refuses its edits in a repo that has a sub-session.

1. Call `feature_status` with `phase: "build"`.
2. Ask with AskUserQuestion where the sub-sessions make the changes:
   - **A worktree per repo (Recommended)**: each sub-session gets its own git worktree of the repo, so the repo's folder stays as it is.
   - **In the repo folders**: each sub-session works in the planned folder itself, on the item's branch.
3. **In the repo folders** only: create the branch in every planned repo now, as the reference says (`bugfix/` for a Bug). With worktrees, each sub-session creates it in its own worktree.
4. Start one sub-session per repo with `mcp__ccd_session__start_session` (load it with ToolSearch if needed): `initiation: "user_asked"` (the user's answer above is the go-ahead), `context: "fresh"`, `cwd` the repo's planned `path`, `use_worktree` per the user's choice, `title` `AB#<id> <repo>: <item title>`, `wake_when_done: true`. With a worktree, also pass `source_branch` the repo's base when that local branch exists. The app may ask the user to allow a folder.
   - Start repos side by side, except one that needs another repo's output first (a generated client or a published contract): start it when that repo's session reports done.
   - The `prompt` is the brief below, and `background` the item in a few lines: what it asks, the spec or plan link if any, the other repos and what each does.
5. Record each repo with `feature_status`: `session` the session id from the result, and with a worktree `path` the worktree folder (`get_session` on that id, or `git -C <repo> worktree list`). The band, the reviewer and Commit & PR read that folder. Link each session for the user as `[AB#<id> <repo>](#<session id>)`.
6. When a sub-session reports, read its full report (`list_events`) and check it against `git -C <path> status` and the diff. Record what it reports: criteria `done` with evidence, `tests: passed` or `failed`, and decisions with `choice`, `by` and `why`. Changes go to the sub-session that owns the repo, with SendMessage to its session id; never edit its files here. If its session is gone, or the user wants a change made here, record the repo without `session` first.
7. Need a repo outside the plan? Ask the user first, then add it to `repos` and start its sub-session.

**The brief** for each sub-session holds:
- AB#<id>, its type, the title and the spec or plan link if any; this repo's part of the change (its plan bullets and New things rows, or what you showed before Start build), the contracts it provides or uses (their shape, not code), the criteria it owns with the test that proves each, and the decisions already made;
- with a worktree: first run `git fetch origin --prune` and `git switch --no-track -c <branch> origin/<base>` in it;
- for a **Bug**: first add a test that reproduces the bug and fails because of the root cause, then fix the cause and see the test pass. If the test passes before the fix, stop and report: the bug may be elsewhere;
- follow the repo's own practices: its CLAUDE.md, the patterns of the feature the change copies, its test style. Add tests for every criterion it owns. Make everything the change adds reachable by a user where the item expects it. Leave no TODOs, commented-out code or debug logging. Touch no other repo;
- **add nothing new that wasn't agreed**: no table, column, endpoint, message, package, page or component beyond the plan's New things table or, without a plan, beyond what you showed before Start build. If one seems needed, ask the user first, saying why nothing existing does the job;
- any choice the item, criteria and plan don't settle goes to the user, with AskUserQuestion in that session. That includes behaviour, wording, defaults, validation, error handling, what users see, and data kept. A purely internal choice that follows an existing pattern it may make itself, with the reason;
- run the repo's build and tests. Where the repo can run here, start it once and try the changed page or endpoint;
- **don't commit, push or open a PR**, and don't run `git stash`, `reset --hard`, `checkout -- …`, `restore`, `clean -f` or `branch -D`. The changes stay uncommitted for the user's review; Commit & PR happens in the orchestrating session;
- end with a report: files changed with one line on why each, criteria met with their evidence, decisions that change what users see (choice, by whom, why), the build and test results, and what someone needs to try it locally: config and secrets, migrations, seed data, feature flags and URLs.

## 5. Review

1. Call `feature_status` with `phase: "review"`.
2. **With Independent review:** spawn the `agentic-midas:feature-reviewer` agent. It works in a fresh context and didn't write the code. Give it the id, the item type, the spec text (behaviour, criteria, out of scope) or the item's criteria, the plan (changes per repo, New things, risks) if there is one, the decisions, and each repo's path, base and branch. It reviews correctness, whether the change really works end to end, over-engineering, and scope.

   **Without it:** show the criteria with the evidence and test results the sub-sessions reported, then go to step 4.
3. **The user picks the fixes.** Show the criteria matrix and the numbered findings grouped by severity. Then ask with AskUserQuestion: fix all fixable findings (Recommended), let me choose (they name the numbers), or skip.
   - Send each picked fix to the sub-session that owns its repo, and wait for their reports. They run their builds and tests again; then ask whether to run the review again.
   - Allow at most 3 rounds; after that, ask whether to go on with the known issues.
   - Never go on with an unresolved high finding unless the user explicitly says so.
   - Set criteria to `verified` with their `evidence`.
4. **With the Change summary page:** publish it as a private Artifact page, loading the artifact-design and artifact-diagramming skills first. It holds:
   - a TL;DR of what changed, then key decisions, open questions and known risks;
   - **How it works**, always, right after the TL;DR: two to four diagrams of the change as built, so a reviewer sees how it works before reading the diff. Start from the plan's diagrams and redraw them as built; where the build differs, update `.midas/<id>/diagrams.md` too. Pick the flows that carry it:
     - the main user action end to end: which components talk, in order, and where data is checked, stored or refused;
     - who reads the result (editor, customer page, other services) and what each may see;
     - the lifecycle of data the change adds: its states and what moves it between them.

     Make each one a figure with a numbered title, an inline SVG (`role="img"`, an `aria-label` that says the flow in one sentence) and a caption of two or three sentences on what the drawing can't show. Use the real component names, mark checks and failure paths, and use the page's colour tokens so both themes work. Render it once and fix overlapping or overflowing text. When the code changes, update the diagrams too;
   - links to AB#<id> and the spec or plan;
   - per repo: branch and changed files (uncommitted), each with one line on why;
   - a map from each criterion to its evidence (code and tests);
   - the decisions table;
   - the review findings, when the run had a review: each one fixed (and how) or skipped (and why);
   - how to test it locally: concrete steps per repo from the sub-session reports (config and secrets, migrations, seed data, feature flags, URLs), then the clicks that show each criterion.

   Without the Artifact tool, write `<tasks>/feature/<id>/summary.html` and use its `file:///` path. `<tasks>` is the `tasks` path `node ${CLAUDE_PLUGIN_ROOT}/scripts/midas-paths.mjs --cwd <root>/<home or any planned repo>` prints when it reports a home (`mode: home`); show its `warnings`. Without a home, write `<root>/.midas/<id>/summary.html` as before, outside every repo. Never stage the summary with the code. Then call `feature_status` with the `summaryUrl`.
5. Tell the user to review the uncommitted changes in each sub-session's diff pane (link each session), using the summary as the map when there is one, then press **Commit & PR**. Comments they leave on a diff go to that sub-session. If they ask for changes, send them to the sub-session, review again when the run has a review, and update the summary.

## 6. Commit and pull requests

1. On **"Commit, push and open the PRs."**: call `feature_status` with `phase: "pr"`.
2. Commit each repo in its recorded `path` as the reference says: team style (`fix:` for a Bug), the item's files staged by name. Ask about any changed file the change didn't touch.
3. Push each repo, then open one draft PR per repo as the reference says. **The description must stand on its own**: the spec and summary are private claude.ai pages nobody else can open. Record the `prs`.
4. Add the **How it works** image to each PR as the reference says. With the plan left out, `.midas/<id>/diagrams.md` may not exist yet: write the main flow as built there first, unless the change stays inside one component. Then update each description with the image and the sibling PR links.
5. Ask with AskUserQuestion (multiSelect) whether to add a comment on the work item with the PR links and the How it works image (`<img src="<attachment url>">`), and whether to move its state. Do only what they pick.
6. Call `feature_status` with `phase: "done"`.

## Rules

- No commit, push, PR, work item comment or state change without its gate or the user's pick.
- Never change git state nobody asked for: no stash, reset, force-push or branch deletion.
- Never guess functionality. Ask, or leave an Open question.
