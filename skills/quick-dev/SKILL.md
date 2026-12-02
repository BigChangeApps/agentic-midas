---
name: quick-dev
description: Implement a task directly with Agentic Midas standards enforcement (no planning mode)
argument-hint: "[task description]"
---

# Quick Dev — Direct Development with Standards Enforcement

This works exactly as if you asked the main agent to implement the task directly — no plan mode. The one addition: discover and enforce the project's coding standards from `.midas/docs/`.

## Workflow

1. **Get the task** — Use the argument if provided. If none, take it from the recent conversation (what was just discussed, an error, a request left open). Only when nothing there is inferable, ask in plain text — "What would you like to implement?" — and wait for the answer: with nothing to pick from it is not a question-tool call, which takes two options or more on Claude Code.

2. **Implement it** — Explore the relevant code and make the changes exactly as you normally would for a direct development request.

3. **Discover and enforce standards (the addition)** — Before coding, take the Standards Compliance Checklist reference: print it from the project root with `node <plugin root>/skills/workflow-engine/scripts/workflow.mjs reference` and one `--at="skills/orchestrator-framework/references/standards-compliance-checklist.md § <section>"` for each of its sections — *Where the standards come from*, *Writing the checklist*, *When there are no standards* and *Verifying the checklist* — in one call (the plugin root two levels above this skill's base directory, as an absolute path), never with the read tool, since the plugin sits outside the project and a host may stop the run to ask before that read. Follow its *Where the standards come from* as you work — including reading a new area's standards before coding it — and apply the matched standards while implementing.

   **Midas standards sources**, in the repo the change lands in: with `.midas/docs/INDEX.md`, also read the review lessons (`.midas/docs/knowledge/review-lessons/<module>.md`) and decision cards it lists for the area. Without it, the standards are the repo's `CLAUDE.md` (plus nested `CLAUDE.md` files in the folders you touch) and `.claude/rules/**`; this replaces the reference's *When there are no standards*. Either way, run `node ${CLAUDE_PLUGIN_ROOT}/scripts/midas-standards.mjs --paths --cwd <repo>`: the files it prints from outside the repo are the home repo's global and stack standards that apply here (`../../reference/midas-paths.md`, **Standards cascade**). Read the ones that match the task's area by their path and first heading (`head -n 5`); where the repo's own standards cover the same topic, the repo's win.

4. **Verify compliance (mandatory)** — After implementing, verify each applicable standard as the reference's *Verifying the checklist* says for work with no plan — report a **Standards Compliance Checklist** (pass/fail per guideline, each annotated with its source file) in your summary, alongside what changed and any tests run. Address any failure before marking the task complete.

5. **Keep the docs index whole** — Never edit `.midas/docs/INDEX.md` or anything under `.midas/docs/standards/`; name every document you changed under `.midas/docs/` in your summary. A convention worth keeping is suggested in one line for `/agentic-midas:standards-update`, never written into a standards file here.

If `.midas/docs/INDEX.md` does not exist, implement against the `CLAUDE.md` and `.claude/rules/**` standards above and mention once that `/agentic-midas:init` can build `.midas/docs/` from the code, the pipelines and past PR reviews.
