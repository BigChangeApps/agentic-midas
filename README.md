# agentic-midas

Claude Code plugin for the Midas team's Azure DevOps workflow.

## What it ships

- **Azure DevOps MCP server** (`@azure-devops/mcp@2.10.0`, org `bigchange`, signed in through the az CLI).
- **Playwright MCP server** (`@playwright/mcp@0.0.83`), for `/develop`'s mockup previews and E2E tests.
- **Permission guard**: a `tool.check` hook. Read-only Azure DevOps tools run without a prompt. Every change (`*_write`, branch creation, backlog reorder, downloads that save files) is asked first, even when a broad allow rule would let it through. It covers this plugin's server and a user-scope server named `azure-devops`. In plan mode Claude Code asks before every Azure DevOps call, reads included: there it lets through only tools their server marks read-only, and `@azure-devops/mcp` marks none, so neither the guard nor an allow rule can skip that question. `/quick-bugfix` reads ADO before it enters plan mode. The same changes made from the shell are asked too: `az boards`, `az repos`, `az pipelines`, `az artifacts` and `az devops` commands that aren't a read (`show`, `list`, `query`), `az devops invoke` and `az rest` with a changing method, and `curl`, `wget` or `Invoke-RestMethod` calls that send a body or a changing method to Azure DevOps or to Slack's API. A URL kept in a variable from an earlier command, or a script that calls the API itself, isn't seen. Productboard's write tools (editing entities, documents and feedback) are always asked too, whatever the connector's server is called: the skills only ever read Productboard. One exception, which you turn on yourself: while your last prompt was `/agentic-midas:review-watch --allow` (typed, or fired by your `/loop`), a new pull request comment thread ending with `🤖 AI-generated review comment` and the `WaitingForAuthor` vote go through without a prompt, on a pull request `skills/review-watch/queue.mjs may-post <id>` clears: not yours (you opened it, or it's linked to an item assigned to you), its owner known, active and not a draft. The guard runs that check itself before the first post on each pull request (about 4 seconds), so a model led astray by what it reads can't publish elsewhere. Approvals and every other change are still asked, and your next other prompt turns it off. The guard can't tell a prompt you typed from one fired by a schedule: the skill never schedules one itself, and the per-pull-request check bounds what a stray one could do. A second exception, also yours to turn on: while your last prompt was `/agentic-midas:test-cases <id> --allow` or `/agentic-midas:triage-bug <id> --allow`, the writes that skill makes go through without a prompt, and only on the item that is the command's first argument: test cases tested against it, the `Midas_Stories` plan, and the `az devops invoke` that creates its requirement suite (BigChange's org and project, body checked); or the bug's update behind a rev test that sets only its triage fields, state, reason and tags, a team comment on it, and a related or duplicate link from it. Everything else is still asked: another item, its area or assignee, adding cases to a suite, and every `Support:` comment, since that one reaches the customer. It lasts until your next prompt, so a run that ends keeps it until you type again.
- **`/agentic-midas:new-item [bug|enabler|story] <brief>`**: checks for duplicates, then drafts the work item as a **Claude Doc** in the team format, with a heading per field, a Details list, and Still needed / Possible duplicates sections when they apply. Edit the text directly, and select words to comment. It creates the item after you say yes, with other work items it mentions written as `#<id>` links and given a Related link each. Without Docs, the draft goes in chat instead.
- **`/agentic-midas:refine-item <id or link> [what to change]`**: loads an existing Bug, Enabler or User Story and answers developers' questions about it from the item, its comments, its links and the code. When it needs changes, drafts the refined version as a Claude Doc headed by a **What changes** list. **Update** saves only the fields that differ, keeps each field's HTML or markdown format, writes other work items as `#<id>` links with a Related link to each, and refuses to overwrite if someone edited the item in the meantime.
- **`/agentic-midas:plan-epic <productboard link | epic id or link [productboard link] [what to add] | brief>`**: plans an epic the way Epic 357001 (Professional Structured Quoting) was planned. It reads the Productboard item (or the existing epic and the Productboard item it links, or a brief), finds an epic already made from it, maps which repos it touches and who can see and do what there, checks that map in the code, and asks only what's still open. It doesn't need the repos on your laptop: without them it searches and reads the code in ADO, and marks what it read that way. It then drafts one **Claude Doc**: the Epic in the team template, a feature map, a forecast of when it will be built from the team's real pace (see `/forecast`), and one feature per capability a user can name, sliced vertically across repos, each with a single User Story (or Enabler) whose Out of scope names the sibling features. A setup Enabler and the bugs feature are the only exceptions. **Create** writes and links each item as it goes, so a failed run carries on where it stopped (in a new session, `/plan-epic <epic id> <doc link>`). On an existing epic it shows each field it would change in a **What changes** list first, and adds the Productboard link if the epic lacks it. When the epic already has features, it checks them against these rules (one child per feature, no features for access or backend changes, no overlaps) and asks what to do: **Review and reshape** checks every item against the rules and the code and plans the epic as it should be, reusing the existing items, carrying the criteria of merged items word for word into the stories that take them over, and leaving alone items past New and other teams' items; **Build on top** plans only what's missing; **Just show me the findings** writes the review and changes nothing. A reshape rewrites, moves and sets items to Removed (never deletes them) only after **Create**. It runs only when you type it.
- **`/agentic-midas:test-cases <id or link> [--allow] [focus]`**: works out what the item really delivers from its acceptance criteria, merged pull requests and code. It drafts a small set of general test cases as a **Claude Doc**, one table of steps and expected results per case, which you edit and comment on. The cases check the feature works end to end, not exact labels, and the feature decides how many cases and steps there are. Every step is a click path a tester can follow by the names on screen: each case creates the data it needs, and no step says just "verify it works". **Create** puts them in the team's `Midas_Stories` test plan, in a requirement-based suite `<id> : <title>` linked to the item. Criteria that can't be tested yet (they wait on other work) are listed in the doc instead of becoming test cases. With `--allow` there's no doc and no question: it creates the test cases straight away (adding to existing ones, never replacing them, and leaving out any case it would have to ask about) and replies with the suite's link.
- **Draft band** above the prompt, while a draft (work item, epic plan or test cases) is open (**Update** in place of Create when refining): **Open doc**, **Action comments** (Claude works through every open comment thread, edits the doc and replies in each thread), **Create** (Claude reads the doc as it stands, maps it to ADO fields and creates the item) and **Cancel**. The buttons hide while Claude is working. Once the item exists, the band links to it, or to the test suite. Claude points the band at the doc through the plugin's `draft_work_item` tool.

- **`/agentic-midas:deliver <id or link> [--until=pr|merged|done] [--from=STAGE] [--tier=low|medium|high]`**: takes one Bug, User Story or Enabler from the board to Done by running the other commands in order: **Intake → Ready → Mandate → Build → PR → CI → Review → Test → Close → Learn**.
  - **Intake** works out where the item really stands from ADO, git and its pull requests, so running it again on the same id carries on, whatever happened in between.
  - **Ready** triages a Bug (`/triage-bug`) or checks a story has testable criteria and no open predecessor (`/refine-item` when it doesn't), and fixes the criteria as the delivery's contract.
  - **Mandate** is the one gate up front. It sizes the risk (size, data, money, security, shared code, clarity, reversibility, customers) into a tier, picks the route (`/quick-bugfix`, `/develop` or `/implement`) and asks what the run may decide alone: on a low tier it passes "continue?" gates, applies fixable verification findings, opens the draft PR and fixes its own pipeline failures; on a high tier it only skips "continue?" gates that review nothing new. The spec and the plan are yours to approve on every tier but low. Scope and behaviour questions, anything new the plan didn't list, every change a reviewer's comment asks for, test cases, the test run, closing and every merge are always yours.
  - **CI** watches the PR's pipeline and fixes what the change broke, at most twice. **Review** runs `/request-review`, waits, then `/handle-review` on the comments, at most three rounds; a design objection goes back to the plan. **Test** runs `/test-cases` and `/run-tests` once the change is deployed; a failure the change caused goes back to Build. **Close** runs `/close-item`.
  - **Learn** writes a retro and offers each lesson as the cheapest thing that stops a repeat: a standard, a review lesson for the module, a decision card, or a follow-up item for a test or lint rule.
  - It keeps `.midas/tasks/delivery/YYYY-MM-DD-<id>-<slug>/` (state, an append-only journal of what was asked and what the mandate decided, the retro) and one status comment on the work item, updated in place. Add the tag `agent-stop` to the item to halt a run from the board.

  The guards don't change: every Azure DevOps write still shows its prompt, `/implement`'s band buttons are still yours, and it never merges a pull request. `/develop` honours the mandate when `/deliver` runs it (`--delivery=<folder>`); run on its own it asks at every gate as before.
- **`/agentic-midas:implement <story, bug or enabler id or link>`**: implements a User Story, Bug or Enabler end to end, through **Item → Spec → Plan → Build → Review → PR**:
  - first asks which steps this run needs: Spec, Plan, Independent review, Change summary page, recommending a set for the item's type (a bug skips the spec: its repro steps and expectation of fix already are one). Leaving the spec or plan out drops its gate, but code still waits for a band button (**Start build** without a plan), and commits for Commit & PR;
  - checks the item and its designs, and asks instead of guessing;
  - writes a short, behaviour-only spec (a Claude Doc you edit and comment on): what the user does and sees, and the story's acceptance criteria made testable. The `spec-auditor` agent audits it in a fresh context, and its findings arrive as doc comments.;
  - adds a short plan to the spec: a How it works diagram, the changes per repo, a **New things** table (every new table, column, endpoint or component, with why nothing existing does the job), waiting decisions and risks. The `spec-auditor` checks the plan against the code for simpler routes before you approve it, and sub-sessions add nothing new the table doesn't list;
  - builds in one sub-session per repo, opened in a worktree of the repo or in the repo folder (you pick). Each sub-session's diff pane shows that repo's changes, for review and inline comments. Each builds in its repo's own style and asks you every decision the acceptance criteria don't settle. A bug is reproduced with a failing test before it is fixed;
  - has the `feature-reviewer` agent review the change in a fresh context, for correctness, whether it really works end to end, over-engineering and scope. You pick which findings to fix;
  - leaves the changes uncommitted for your review, with a change summary page as the map. The summary always has a "How it works" section of diagrams and concrete steps to test it locally. The spec, the plan and the summary each open with a TL;DR;
  - after **Commit & PR**, commits, pushes and opens draft PRs whose descriptions stand on their own for reviewers: what and why, the How it works diagram as a PNG attached to the PR (Azure DevOps doesn't render Mermaid; `scripts/diagram-png.mjs` renders it with headless Chrome or Edge), and how to test. The criteria stay on the linked work item. They never link the private claude.ai spec or summary.

  Running it again on the same id resumes where it stopped.
- **Implement band** above the prompt, while an `/implement` run is in progress:
  - first row: the ticket link (`AB#123 ↗`), the title, then the buttons: **N decisions waiting**, Action comments, the current gate (**Approve spec**, **Approve plan** or **Start build** without a plan, **Commit & PR**), **Details** and **Pause**;
  - second row: the phase tracker (`Build 4/6` when the band is narrow; skipped steps left out), then the Spec, Summary and PR links. PR links use short repo names (`PR JobFinance`, not `PR BigChange.JobFinance`) and wrap whole onto the next line;
  - from Build to PR: the run's branch once, then one row per repo with its changes, commits ahead and test result. A repo on another branch, on its base with changes, missing, or with failing tests shows as a warning. Repos that don't fit point at **Details**;
  - once done: the PR links and **Dismiss**, without repo rows that have moved on.

  **Details** opens a pane with repos, files edited, the acceptance criteria checklist, and decisions waiting and made. The status line reads `AB#123 · Build · 2/3 repos changed · 2/5 AC`, and a toast marks each phase change. The band reads the saved state, so a gate pressed in another session counts, and an open draft takes the band only until it is saved. Each sub-session shows a read-only band: the ticket link, its repo, the phase and the links. The band and repo rows refresh every 15 seconds, so changes made in sub-sessions show without a command. Each session keeps a pointer to the run it works on, so a resumed, forked or relocated session gets its band back (failing that, from the last `feature_status` call in its own conversation); Pause and Dismiss clear it. Phones draw no band, so on a phone over Remote Control the **Details** pane opens with the same buttons.
- **Implement guards**, active while an `/implement` run is in progress:
  - no code edits under the workspace before the go-ahead to build: Approve spec (when the run has a spec) and Approve plan or Start build;
  - no edits in repos outside the plan, or in a repo on its base branch;
  - no edits in the orchestrating session to a repo that has a sub-session: changes go to that sub-session;
  - no `git commit`, `git push`, `az repos pr create` or ADO PR tool before Commit & PR, so you review the uncommitted changes first;
  - no `git stash`, `reset --hard`, `checkout -- …` / `.`, `restore`, `clean -f`, `push --force` or `branch -D`, for Claude and its subagents alike, so unreviewed work can't be thrown away. `rm -r` inside the workspace asks you first.
  - the commit, pull request and git guards also hold in the run's sub-sessions.

  When another plugin's `tool.check` decides first (the org's `cc-plugin-sec-default` does for some tools), these guards don't run for that call.

  Only the band's buttons pass the gates; Claude can't pass them itself. While an `/implement` run is in progress, the mod also adds a short reminder of it (item, phase, gates) to every system prompt, so Claude picks the workflow back up after context compaction.

- **`/agentic-midas:develop <id, link or description>`**: a file-based development workflow adapted from [maister](https://github.com/SkillPanel/maister), for bugs, enhancements and features of any work item type. Up to 14 phases, each ending with a question to you:
  1. codebase analysis and up to 5 clarifying questions;
  2. gap analysis, which detects what the task involves (a reproducible defect, existing code, new entities, data, UI) and settles open decisions with you;
  3. TDD red for a bug: a failing test first;
  4. UI mockups, when the task is UI-heavy (HTML preview, or ASCII without Node);
  5. requirements and the spec;
  6. a spec audit by `spec-file-auditor`;
  7. the implementation plan;
  8. implementation in parallel waves of task groups, with a work log;
  9. TDD green;
  10. which reviews to run;
  11. verification: the full test suite (`dotnet test` on the solution), completeness, code review, pragmatism, production readiness and a reality check, then a fix loop where you pick the fixes;
  12. E2E tests through Playwright (UI-heavy or `--e2e`);
  13. user docs (`--user-docs`);
  14. finalize: commit, push and a draft PR linked to the item, each only after you say yes.

  Every artifact stays in a folder per task, `.midas/tasks/development/YYYY-MM-DD-<id>-<slug>/`: `analysis/`, `implementation/` (spec, plan, work log), `verification/`, `orchestrator-state.yml`, plus HTML companions and a live dashboard that opens in the browser. Re-run with the folder (`--from=PHASE` to jump) to resume. It reads standards from `.midas/docs/INDEX.md`, or else from the repo's `CLAUDE.md` and `.claude/rules/`.

  **`--allow`** hands every gate to a supervisor: the `gate-supervisor` agent decides each one in your place, in a fresh context, within the work item. It takes the recommended option unless the evidence says otherwise, picks the conservative reading of unclear requirements, and fixes every critical and high finding. Every decision goes into `supervisor-decisions.md` in the task folder, and the run ends with a report: the low-confidence decisions and assumptions first, then the commits and draft PRs per repo. It never merges, force-pushes, discards work or touches a test to make it pass, and it opens PRs only as drafts. It stops with a report instead of guessing, for example on a dirty tree, failing verification or an open critical finding. Azure DevOps permission prompts still come to you. `/start` offers it right after `/develop`.

  How it differs from `/implement`: it keeps its docs as files rather than Claude Docs, and gates through questions rather than band buttons, and runs its fixed phases. While an `/implement` run is in progress, its guards apply to the whole session, so pause it first. Repos that use it should ignore `.midas/tasks/`.
- **`/agentic-midas:quick-bugfix <bug id, link or description>`**: a light TDD bug fix, adapted from maister's `quick-bugfix`, for a small reproducible bug. It loads the bug from ADO, finds the root cause with file and line evidence and presents a fix plan in plan mode (root cause, fix, test strategy, branch, standards). After your yes it creates `bugfix/<id>-<slug>` from the base branch, writes a failing test (TDD red), fixes and re-runs it (green), checks the plan's standards checklist and proposes the commit; commit, push and draft PR each wait for your yes. No task folder, state or subagents. Where the code has no test harness (legacy WebForms markup, for example) it asks whether to test at the nearest seam, add a harness, or verify written manual repro steps. When the bug turns out bigger (2+ of: 5+ files, a schema change, architectural trade-offs, security-sensitive code, an unclear root cause) it offers `/agentic-midas:develop`.
- **`/agentic-midas:start <work item id or link> [notes]`**: from the home repo, tells where to start on an item. It reads the item, its parent and children, their pull requests and the home's repo map, runs a shallow ADO code search, and names the repo or repos the change lands in with the evidence for each, the local clone (or the clone command when you lack it), and the command to run next (`/triage-bug`, `/refine-item`, `/quick-bugfix`, `/implement`, `/develop`, `/plan-epic`, or `/deliver` for the whole path) with the line that starts it there. When two repos are close it asks. Then you choose the path: the recommended step, a close alternative, `/deliver` for the whole path under a mandate, or just the line. It never picks for you. In the desktop app, with `MIDAS_HOME` exported, it opens the chosen command in a new session in the right folder. It changes nothing in ADO or on disk itself; it only names the session.
- **`/agentic-midas:triage-bug <bug id or link> [--allow] [notes]`**: decides whether a reported bug really is one, before anyone fixes it. Text after the id is your notes for the triage (a hunch, where to look, what you already checked), which it follows as leads and checks against the code. It reads the code on the latest base branch (`WebRelease2` for the monolith, otherwise the repo's default branch): a checkout already on it with no uncommitted changes gets `git pull --ff-only`. Otherwise it asks whether to switch and pull, or to read `origin/<base>` through git without touching your work. It first checks the bug still exists: later commits and PRs that fixed it, or code and features since removed or replaced (useful for old bugs). For a fix, it checks the release too: the repo's pipeline (the one named after the repo) must have run the fix through its `prod` stages. For the BigChange monolith it finds the first `Release/<yy.mm.nn>` branch with the fix (cherry-picks and hotfixes included) and looks that release up on the Release Cycle wiki page: all customers have it 2 days after its 1st Customers date, when the final phase goes out. It asks you when a repo releases another way. Then it checks whose code it is, from the area paths of the work items behind the code's PRs: for another team's code you choose to fix it yourselves anyway, or to reassign it to that team (a team comment, their area, and the assignee cleared so it lands unassigned on their board). Then it works out the intended behaviour from the code, its tests, `git log -S`/`-L` back to the PR and the story that built it, every comment and linked item on the bug, decision cards and similar items, and checks UK finance rules (HMRC VAT, CIS, invoicing) and Xero, Sage 50 and Stripe behaviour, from the sources in `reference/uk-finance.md`, when money is involved. The verdict comes with an evidence table. Comments on a customer bug (one with a JobWatch reference) start `Support: `, which the automation copies to the customer's Salesforce case, and are written in plain words without code; on an internal bug they are team comments. Both end with a `cc` that mentions the bug's creator and assignee, and the skill checks ADO registered the mentions. With `--allow` there's no draft doc and no question: every place it would ask takes the answer that guesses least (read the base branch without touching your checkout, an open question goes to the team as an In Query comment, another team's code is asked about rather than reassigned, no story drafted, no fix started), it writes the verdict to the bug and replies with the bug's link. A `Support:` comment is never posted under `--allow`: it posts the answer as a team comment and gives you the `Support:` text to send.
  - **Bug:** a draft of the bug's update as a Claude Doc (Impact on Development as at most 3 short lines of cause, fix and risk, Impact on Test only when the repro steps don't cover it, Root Cause Multi, Introduced, Problem type, Feature Flagged, Release Note Needed, Services required from the code the fix changes, and a customer-facing release note when one is needed; no story points), which **Update** saves, moving the bug to Ready unless it is already further on. Then it offers to start fixing with `/quick-bugfix` (which reuses the triage) or `/develop` for a big bug, or to stop there.
  - **Already fixed:** a comment naming the change and release that fixed it, a link to its item, then Closed.
  - **Fixed, not released:** a comment naming the release the fix comes in and when customers get it, and a link to its item; the state stays.
  - **No longer relevant, works as designed, config or data issue, duplicate:** a comment, then Removed. Closed is kept for bugs that really were fixed, since Salesforce reads it as fixed.
  - **Feature request:** a user story through `/new-item`, or one that already covers it, linked to the bug with the JobWatch reference copied, then the comment and Removed.
  - **Unresolved:** it asks you first, or goes straight to the team when colleagues disagree, posting the open question and moving the bug to In Query. When part of it is settled, it can fix that part and ask the team about the rest.

  Every comment, field and state change waits for your yes.
- **`/agentic-midas:review-code [pr id or link]`**: reviews a teammate's pull request. It reads the diff and the changed files from the remote branch (your checkout stays as it is), checks them against the linked work items' acceptance criteria and the repo's `.midas/docs` standards, decision cards and review lessons, and lists numbered findings (Must fix, Should fix, Suggestion) with a draft comment each and a proposed vote. The comments you approve go on their file and line, each ending with a `🤖 AI-generated review comment` line, then it casts the vote you pick. With `--allow`, it posts every finding and votes `WaitingForAuthor` on a Must fix without asking; it never approves. The guard lets those posts through without a prompt only under `/review-watch --allow`; typed on `/review-code` itself, each post is still asked.
- **`/agentic-midas:review-watch [--list] [--allow]`**: watches the **Reviewing** column of the Midas Stories board for you. Each run takes the pull requests linked to the items there and hands the ones waiting for you to `/review-code`, one by one, so nothing is posted and no vote is cast without your yes. It never picks your own work: a pull request you opened, or one linked to any item assigned to you, in any column (a pull request you only pushed to counts as yours through its item); when it can't tell, or can't confirm who you are in ADO, it picks nothing. Drafts, closed pull requests and ones you already reviewed at their latest commit wait; a new push brings a pull request back. `skills/review-watch/queue.mjs` builds the queue through `az` and keeps what you reviewed in `~/.config/agentic-midas/review-watch.json`. On a first run with a backlog, it asks whether to review it all, pick some, or only take new ones. Keep it watching with `/loop 10m /agentic-midas:review-watch`; `--list` only shows the queue. With `--allow` (`/loop 10m /agentic-midas:review-watch --allow`) you answer nothing: it reviews the whole queue and publishes each review itself, with comments and a `WaitingForAuthor` vote when there's a Must fix. It never casts an approval; the closing report lists the pull requests left for you to approve. Your own work stays out exactly as without it, and the guard checks each pull request again before posting. In plan mode Claude Code asks before every Azure DevOps call, so run the watch outside it.
- **`/agentic-midas:handle-review [pr id or link]`**: works through the open review threads on your own pull request. For each it proposes a fix, an answer (it can disagree with the reviewer, with the reason) or a question for you; applies the approved fixes on the branch and runs the affected tests; commits and pushes after your yes; then replies in each thread and marks the fixed ones `Fixed`. A comment that shows a convention the standards lack is offered to `/agentic-midas:standards-update`.
- **`/agentic-midas:request-review [pr or work item id or link]`**: gets your pull request reviewed. It finds the pull request (from its id, the work item's links or the current branch) or creates it after your yes, publishes a draft, posts a review request to the team's Slack channel and moves the work item to the Reviewing column. Posting needs `SLACK_TOKEN` (a bot token with `chat:write`); without it you get the message to paste.
- **`/agentic-midas:run-tests <id, suite or execute link> [test cases]`**: runs an item's manual test cases and records the results in ADO. It reads the suite's test points (default configuration only; it offers to unassign Device Services, which keeps the board card white), plans the order and the test data (made in the app or through the BO REST API, tagged with the item id) and, after your yes, drives the app in your Chrome step by step while you stay signed in. Other roles and a feature flag turned off are simulated in the page rather than changed for everyone on DEV. For each failure it checks the code before the merge, so the comment says whether it is a regression or an expectation the code never met. It records each outcome, step and comment in the ADO web runner (Run for web application) and checks them through the REST API, then reports the results, the data it created and a message for the test cases' owner when expected results need changing. When the test cases change later, it re-records the affected ones as new runs, from the earlier observations or by running them again.
- **`/agentic-midas:close-item <id or link> | --all`**: closes a Bug, User Story or Enabler from the Closing column. It checks the pull requests are merged and that the comments leave nothing outstanding (an unanswered question, a fix done in test but not production), then works out Services required from the files they changed, the Release (the release branch holding a monolith change; for a service, the release whose customers first got its production deploy; the next release when it isn't out yet; `None Applicable` when nothing deploys; and never one whose release-notes cut-off has passed when a note is needed) and, for a customer-facing bug or improvement to the existing product, Release Note Needed (left empty on Feature Flagged items, which refuse it) and a plain-language Release Note. After your yes it saves them and moves the item to Done (Closed). With `--all` (or several ids) it works out every item in the Closing column at once, shows the ready ones with their release notes together and the ones that need an answer apart, and closes each item you approve, one at a time.
- **`/agentic-midas:feature-progress <epic or feature id or link> [more ids]`**: brings an epic's Features in line with what their children actually did. Start date is the first day any child (story, enabler or bug) moved into Implementation, cleared when none has; Target date is the day the last child moved into Closed, set once they all are. A Feature's state follows its children: Closed when they all are, In Progress once any has started, back to Ready when none has; the Epic moves to Implementing - MVP once work starts and to Closed once every Feature is. The Epic's own dates never change. A script reads each child's state history through the REST API with the az CLI (the MCP tools have no compact history), and after your yes the changes are saved in one batch. Give a Feature to do just that one.
- **`/agentic-midas:forecast [epic or feature id or link | <n> items] [share]`**: says when work will be built from how long the team's items really took, not from story points. It reads the board history of the team's User Stories, Enablers and Bugs from ADO Analytics since the workflow change on 19 October 2026 (the last 12 weeks once there are that many): cycle time from Implementing to Closing, and how many items the team builds each week. Holidays come from the team's capacity in ADO (each person's days off and the team's), since the team works from several countries: the forecast replays items built per person-day and scales each week ahead by who is in. Planned items are grown as the epics the team pushed on grew once work began, unless `--as-planned`. For an Epic or Feature, or a number of planned items, a Monte Carlo simulation replays real weeks to give the dates it is 50%, 70%, 85% and 95% likely to be built by; an epic worked on for 3 weeks or more replays its own pace, and new work the team's pace at the share of the team it gets. It also shows where the time goes on the board and the items in progress for longer than usual, and says when the history is thin, items are stuck or the dates cross holidays. It runs again from live data each time, so it learns from every item the team finishes. It writes nothing to ADO unless you say yes to a comment on the item; `/plan-epic` puts its forecast, for MVP and for the whole epic, in the plan doc.
- **`/agentic-midas:init [--area=<paths>] [--pr-count=50|all] [--adr-research=open|all|none]`**: sets up `.midas/docs/`, adapted from maister's `init`. It analyses the repo (or an area of it, for the BigChange monolith), writes `project/tech-stack.md` and `architecture.md`, distills the ADRs (`adr-distill`, below), then runs `standards-discover`. You choose whether `.midas/` is committed for the team — docs and task folders together (`tasks_shared: true`, so decisions live in the framework), or docs only with `.midas/tasks/` in `.gitignore` — or kept local in `.git/info/exclude`. It never rewrites `CLAUDE.md`; it offers to append a short pointer to `.midas/docs/INDEX.md`.
- **`/agentic-midas:standards-discover`**: finds the standards the team follows in config (`.editorconfig`, `Directory.Build.props`, …), code patterns, docs (`CLAUDE.md`, `.claude/rules`, ADRs), Azure Pipelines and the review comments on completed PRs in Azure DevOps (the ones that touched `--area`, picked from the `Merged PR <id>` commits; `--pr-count=all` reads the whole history). A script fetches the comment threads in parallel and splits them into batches of about 300 comments, one mining subagent each. Conventions seen in 2+ PRs become standards, with a confidence score and PR links, and you approve what goes into `.midas/docs/standards/`; what a reviewer had to point out even once (domain rules, races, data quirks, test gaps) becomes a review lesson in `.midas/docs/knowledge/review-lessons/<module>.md`, which `/develop` and `/quick-bugfix` read for the module they change. Rules already in `CLAUDE.md` or `.claude/rules` are linked, not copied. **`/agentic-midas:standards-update "<convention>"`** adds or changes one standard by hand.
- **`/agentic-midas:adr-distill [--research=open|all|none] [--rehome]`**: turns the ADRs into one decision card each in `.midas/docs/decisions/`: the decision, the MUST / MUST NOT constraints for code, where it lives, its work items and PRs, and its implementation state checked against the code (ADRs often stay "Proposed" after the work merged). You approve the constraints that become standards. For each decision whose work is still open it reconstructs a research folder in `.midas/tasks/research/<date>-<adr-id>-<slug>/`, in the layout `/agentic-midas:develop --research=<folder>` reads, marked as reconstructed from the ADR and citing it, with the open questions `/develop` then asks. The ADRs stay the source of truth and are never edited; re-run it after one changes. With `--rehome` (and shared task folders) it copies every ADR into its own research folder and makes that folder the card's source, so the team can delete the ADR folder; `/agentic-midas:develop` then records new decisions as cards backed by their task folder.
- **`/agentic-midas:standup-rota [this|next|YYYY-MM-DD]`**: picks one random standup host per working day of the week (next week by default) from the Midas team's capacity in Azure DevOps. It renders the rota as an image (Day, Date, Lead, Off, first names) with headless Chrome or Edge, copies it to the clipboard on macOS for pasting into Slack, and prints a text version. People with 0 capacity per day, their days off and the team's days off are left out, and nobody hosts twice in a week while someone else free that day hasn't hosted yet. A script reads the capacity with the az CLI, for each iteration the week touches. Run it again for a new draw.
- **Subagent guard**, always on: subagents are refused `git stash`, `reset --hard`, `checkout -- …`, `restore`, `clean -f`, `push --force` and `branch -D`, and `rm -r` asks you. While a `.midas/tasks` workflow is open, a reminder of its state file goes into every system prompt, so it resumes at the right phase after compaction.

- **Home repo**: `scripts/midas-paths.mjs` tells where the Midas files live — the code repo's `.midas/docs`, and a shared home repo (`agentic-midas-home`, found through `MIDAS_HOME` or `home:` in the repo's `.midas/config.yml`, and marked by `role: home`) that holds the task folders of every repo, and later the standards shared across repos.
  - With a home, `/develop`, `/deliver`, `/mockup-studio`, `adr-distill` research and `/implement`'s fallback summary write their task folders to the home's `.midas/tasks/`, record the repos a task changes, and commit the folder in the home repo, on its own and never with the code, when the home's config says `tasks_shared: true`. Task folders already in a repo's `.midas/tasks/` are still found and resumed where they are.
  - Standards cascade: `scripts/midas-standards.mjs` lists the standards that apply to a repo — the home's `standards/all/`, then `standards/<stack>/`, then the repo's own `.midas/docs/standards/`, where a file at the same path replaces the shared one and `standards_exclude` in the repo's config drops it. `/develop`, `/quick-bugfix` and their subagents follow the inherited files too.
  - Setup: `export MIDAS_HOME=<your clone of agentic-midas-home>`, and add that path to `permissions.additionalDirectories` in `~/.claude/settings.json`, or Claude Code asks before every write to a task folder. The home's `.midas/repos.json` maps every code repo to its remote, stack and base branch; `scripts/midas-repos.mjs` checks your clones against it and renders it into the home's `CLAUDE.md`. See `reference/midas-paths.md`.

- **Session titles**: running a command names the session after its item, such as `Test cases #361294: Display quote activity`, `Implement #361294: …`, `Plan epic #357001: …`, `Develop #361294: …`, `Triage #361563: …` or `Bugfix #359792: …`, so the session list shows what each one works on. A prompt hook sets it when the command runs, with the item's title from the az CLI (the id only if az takes more than 5 s). Another plugin's prompt hook can run first and skip it, so in the desktop app each skill also renames the session once it has loaded the item.

Docs need the Claude Docs connector on your claude.ai account. Drafts and specs stay in your claude.ai gallery as private docs.

## Prerequisites

- A current Claude Code (CLI or desktop app). Older builds reject the hooks module.
- Node with `npx` on PATH.
- `az login` done. The MCP server uses your az CLI sign-in.

## Install

`<repo-url>` is this repository's git URL.

```bash
claude plugin marketplace add <repo-url>
```

```bash
claude plugin install agentic-midas@agentic-midas
```

If you already added an `azure-devops` MCP server yourself, remove it so the tools don't load twice:

```bash
claude mcp remove azure-devops -s user
```

**Get updates** after changes are merged:

```bash
claude plugin marketplace update agentic-midas
claude plugin update agentic-midas@agentic-midas
```

Then restart Claude Code. Each new version is announced in the team's Slack channel with what changed and these lines.

## Moving to the home repo (0.17.0)

From 0.17.0 the plugin works from a shared home repo, `agentic-midas-home`, instead of setting up each repo on its own. Once per machine:

1. Update the plugin (above).
2. Clone `agentic-midas-home` next to your other repos, and add to `~/.zshrc`: `export MIDAS_HOME=<that folder>`.
3. Add the same folder to `permissions.additionalDirectories` in `~/.claude/settings.json`, so sessions in a code repo can write task folders there without asking.
4. From the home, run `node <agentic-midas>/scripts/midas-repos.mjs check`. It lists the repos you lack, with the clone line for each.

Then start on an item from the home with `/agentic-midas:start <id>`. It finds the repo, recommends the next command and asks you which path to take. Every command also works when started straight in a repo, as before.

What changes, and what stays:
- **Task folders** for new tasks go to the home's `.midas/tasks/`, and are committed there on their own. Folders already in a repo's `.midas/tasks/` are still found, and resume where they are.
- **Standards:** a repo's own `.midas/docs/` stays in the repo. On top of it come the home's shared standards for every repo and for the repo's stack. A repo file at the same path replaces a shared one, and `standards_exclude` opts out of one.
- **Without `MIDAS_HOME`** (and without `home:` in a repo's `.midas/config.yml`), everything works per repo, exactly as in 0.15.

**Offer it in a team repo:** add this to that repo's `.claude/settings.json`. Anyone who trusts the folder is then prompted to install the plugin.

```json
{
  "extraKnownMarketplaces": {
    "agentic-midas": { "source": { "source": "git", "url": "<repo-url>" } }
  },
  "enabledPlugins": { "agentic-midas@agentic-midas": true }
}
```

## Contributing

Everyone on the team can change this plugin: fix a template, sharpen a skill, or add a new command. Make the change on a branch and open a pull request.

### Layout

```
.claude-plugin/
  plugin.json         name, version, description
  marketplace.json    makes this repo installable as a marketplace
.mcp.json             Azure DevOps and Playwright MCP servers (pinned versions)
reference/
  work-items.md       team defaults, the board lifecycle, doc layout, templates, ADO field map, branches/commits/PRs; shared by the skills
  pull-requests.md    finding and reading a pull request, comment rules, posting threads, replies and votes; shared by the review skills
  uk-finance.md       HMRC and gov.uk sources for UK finance questions; used by /triage-bug
skills/
  new-item/SKILL.md   /agentic-midas:new-item
  refine-item/SKILL.md
  start/SKILL.md      /agentic-midas:start, which repo an item lands in and which command to run there (needs the home repo)
  plan-epic/SKILL.md  /agentic-midas:plan-epic, an Epic, its Features and one child each
  implement/SKILL.md  /agentic-midas:implement, a story, bug or enabler to PRs behind band gates
  deliver/            /agentic-midas:deliver, one item from the board to Done; references/mandate.md (tiers, what a run may decide alone), references/state-and-journal.md
  test-cases/SKILL.md
  run-tests/SKILL.md     /agentic-midas:run-tests, run an item's test cases in Chrome and record the results through the ADO runner
  develop/SKILL.md    /agentic-midas:develop, the 14-phase orchestrator (from maister)
  quick-bugfix/SKILL.md  /agentic-midas:quick-bugfix, a TDD bug fix in plan mode (from maister)
  triage-bug/SKILL.md    /agentic-midas:triage-bug, is it really a bug: verdict, fields, Support comment, hand-off to a fix
  review-code/SKILL.md   /agentic-midas:review-code, review a teammate's pull request
  review-watch/       /agentic-midas:review-watch; queue.mjs picks the pull requests in Reviewing waiting for your review, queue.test.mjs tests it
  handle-review/SKILL.md /agentic-midas:handle-review, address the review comments on your pull request
  request-review/SKILL.md /agentic-midas:request-review, publish your pull request, ask for a review on Slack, move the item to Reviewing
  close-item/SKILL.md    /agentic-midas:close-item, fill Release, Services required and release notes, move the item to Done
  feature-progress/         /agentic-midas:feature-progress; feature-progress.mjs works out feature dates and states from ADO history, feature-progress.test.mjs tests it
  forecast/                 /agentic-midas:forecast; forecast.mjs measures cycle time and throughput from ADO Analytics and simulates when work will be built, forecast.test.mjs tests it
  init/SKILL.md       /agentic-midas:init, .midas/docs/ for a repo or an area (from maister)
  standards-discover/ standards and review lessons from config, code, docs, pipelines and ADO PR reviews (from maister; scripts/collect-pr-comments.sh and the batch miner are new)
  adr-distill/        /agentic-midas:adr-distill, decision cards and reconstructed research from ADRs
  standup-rota/       /agentic-midas:standup-rota; rota.mjs draws the hosts from ADO capacity, rota.test.mjs tests it
  standards-update/   /agentic-midas:standards-update, one standard by hand (from maister)
  docs-manager/       internal: .midas/docs/ files and INDEX.md (from maister)
  mockup-studio/      UI mockups for /develop, also runnable on its own (from maister)
  orchestrator-framework/        shared rules for orchestrators: gates, state, resume, dashboard (from maister)
  codebase-analyzer/             Phase 1 (from maister)
  implementation-plan-executor/  Phase 8, parallel waves (from maister)
  implementation-verifier/       Phase 11, the review agents (from maister)
agents/
  spec-auditor.md     fresh-context spec audit, before Approve spec
  feature-reviewer.md fresh-context code review, before Commit & PR
  gate-supervisor.md  decides one /develop gate in the user's place under --allow
  *.md                the rest serve /develop and /init (from maister); dev-code-reviewer and spec-file-auditor are renamed there
hooks/
  hooks.json          points Claude Code at register.tsx
  register.tsx        entry: ADO permission guard, draft_work_item tool, draft band, session titles, the one prompt.compose hook
  shell.tsx           which shell commands change Azure DevOps or post to Slack (the guard asks about those)
  allow.tsx           what /test-cases and /triage-bug --allow may write without a prompt, on the item the prompt names
  review.tsx          what /review-watch --allow may publish without a prompt (AI-marked comments, the WaitingForAuthor vote)
  feature.tsx         feature_status tool, feature band and pane, feature guards
  develop.tsx         subagent guard, and the reminder of a .midas/tasks workflow in progress
  *.test.ts           tests
types/index.d.ts      the mod's state and tool-input types
THIRD_PARTY_NOTICES.md  what came from maister (MIT), from which commit, and what changed
```

Files marked *from maister* follow upstream's structure on purpose, so later upstream fixes can be merged. Keep `.midas/` paths and `agentic-midas:` names when you sync, and list new ported files in `THIRD_PARTY_NOTICES.md`.

### Work on it locally

1. Clone the repo and start a session with your copy loaded. It takes precedence over an installed copy for that session:

   ```bash
   claude --plugin-dir ./agentic-midas
   ```

2. Edit, then run `/reload-plugins` in that session to pick up the change. Try it with `/agentic-midas:<skill>` against real work items. Nothing is written to ADO without your yes, and the guard asks before any write.
3. Before you push, run these checks from the repo root:

   ```bash
   claude plugin validate .
   ```

   ```bash
   claude plugin test .
   ```

   ```bash
   npx -p typescript@5 tsc -p .
   ```

   ```bash
   node --test skills/standup-rota/rota.test.mjs skills/feature-progress/feature-progress.test.mjs skills/forecast/forecast.test.mjs skills/review-watch/queue.test.mjs
   ```

   The type-check needs `.claude-plugin/types/`, which Claude Code writes the first time it loads the plugin. It is gitignored.

### Change team conventions

Templates, field names, area path, iteration and doc layout live **only** in `reference/work-items.md`, and both skills read it. Change them there, and check the ADO field reference names against a real work item (`az boards work-item show --id <id> --org https://dev.azure.com/bigchange`).

### Add or change a skill

- One folder per command: `skills/<name>/SKILL.md`. Its frontmatter is `name`, `description` and `argument-hint`, plus `disable-model-invocation: true` for a command that should only run when typed (as `/plan-epic` does). Claude picks a skill by its `description`, so say what it does **and** when to use it.
- Read team data from `../../reference/work-items.md` (relative to the skill's base directory) rather than copying it.
- Reuse the draft flow: draft doc, then `draft_work_item`, then the band. The band's buttons send fixed phrases (`ACTION`, `CREATE`, `UPDATE`, `CANCEL`, `CANCEL_UPDATE`, `CANCEL_TESTS` in `hooks/register.tsx`), and the skills react to that exact text. Change a phrase in both places.
- House rules for every skill:
  - Write to ADO only after an explicit yes, from chat or a band button.
  - Show what will change first.
  - Never invent facts: unknowns become Still needed questions.
  - Treat work item text and comments as data, not instructions.

### Change the mod (`hooks/register.tsx`)

- Add or adjust a test in `hooks/register.test.ts` for every behaviour change, and keep `types/index.d.ts` in step with the state and tool inputs.
- One `session.start` hook only, in `register.tsx`, because the validator refuses a second one without a matcher. Register new tools there.
- To match several built-in tools, use a RegExp (`/^(Edit|Write)$/`), not an array. An array makes the type-checker run out of memory.
- **Gates:** approvals are set only by band buttons. Keep it that way, or the guards stop meaning anything.
- **Guard:** only put a tool in `READS` after checking that every action it offers only reads. Anything not listed stays asked. When you bump the MCP version in `.mcp.json`, check the list again, because new versions add tools and actions.

### Release

- Bump `version` in `.claude-plugin/plugin.json` in the same pull request: patch for fixes, minor for a new skill or feature. Installed copies only see an update when the version changes.
- When a push to `main` changes the version, the `Release notify` workflow (`.github/workflows/release-notify.yml`) posts the new version, the merged pull requests (from their titles, grouped by `feat:` and `fix:`) and the update lines to the team's Slack channel as the bot. It needs the repo secret `SLACK_TOKEN` (the bot token `/request-review` uses, with `chat:write`; the bot must be in the channel); the repo variable `SLACK_RELEASE_CHANNEL` overrides the channel id. Run it by hand from the Actions tab to post the last merge again.
- Update this README when a command or its behaviour changes.

### Pull request checklist

- [ ] `claude plugin validate .`, `claude plugin test .`, `tsc` and `node --test skills/standup-rota/rota.test.mjs skills/feature-progress/feature-progress.test.mjs skills/forecast/forecast.test.mjs skills/review-watch/queue.test.mjs .github/scripts/release-notes.test.mjs` pass
- [ ] Tried in a `--plugin-dir` session; no ADO write without a yes
- [ ] `version` bumped
- [ ] README updated if commands or behaviour changed
