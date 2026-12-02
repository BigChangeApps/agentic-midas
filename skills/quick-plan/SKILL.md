---
name: quick-plan
description: Enter planning mode with Agentic Midas standards enforcement
argument-hint: "[task description]"
---

# Quick Plan — Plan Mode with Standards Enforcement

This works exactly like Claude Code's built-in plan mode, with one addition: the resulting plan must discover and enforce the project's coding standards from `.midas/docs/`.

## Workflow

1. **Get the task** — Use the argument if provided. If none, take it from the recent conversation (what was just discussed, an error, a request left open). Only when nothing there is inferable, ask in plain text — "What would you like to plan?" — and wait for the answer: with nothing to pick from it is not a question-tool call, which takes two options or more on Claude Code.

2. **Enter plan mode** — Call `EnterPlanMode` and let plan mode run exactly as it normally does (explore the codebase, design the approach, write the plan, then `ExitPlanMode` for approval). Do not redefine its phases.

3. **Discover and enforce standards (the addition)** — Before planning, take the Standards Compliance Checklist reference — print it from the project root with `node <plugin root>/skills/workflow-engine/scripts/workflow.mjs reference` and one `--at="skills/orchestrator-framework/references/standards-compliance-checklist.md § <section>"` for each of its sections — *Where the standards come from*, *Writing the checklist*, *When there are no standards* and *Verifying the checklist* — in one call (the plugin root two levels above this skill's base directory, as an absolute path), never with the read tool, since the plugin sits outside the project and a host may stop the run to ask before that read — and follow it while planning: it says where the standards come from and which files must be read, how to fold them into the plan and write its **`## Standards Compliance Checklist`**, and the note the plan carries when the project has no standards. This checklist is verified after implementation.

   **Midas standards sources**, in the repo the plan changes: with `.midas/docs/INDEX.md`, also read the review lessons (`.midas/docs/knowledge/review-lessons/<module>.md`) and decision cards it lists for the area. Without it, the standards are the repo's `CLAUDE.md` (plus nested `CLAUDE.md` files in the folders the plan touches) and `.claude/rules/**`; this replaces the reference's *When there are no standards*, and the plan mentions once that `/agentic-midas:init` can build `.midas/docs/` from the code, the pipelines and past PR reviews. Either way, run `node ${CLAUDE_PLUGIN_ROOT}/scripts/midas-standards.mjs --paths --cwd <repo>`: the files it prints from outside the repo are the home repo's global and stack standards that apply here (`../../reference/midas-paths.md`, **Standards cascade**). Read the ones that match the task's area by their path and first heading (`head -n 5`); where the repo's own standards cover the same topic, the repo's win. The checklist cites these files like any other standard.

Do not call `ExitPlanMode` until the plan reflects the applicable standards and includes the Standards Compliance Checklist (or, with no standards from any of these sources, the "no standards found" note).

4. **After approval — implement and verify (mandatory)** — Once the plan is approved and you implement it, go through the `## Standards Compliance Checklist` and verify each item as the reference's *Verifying the checklist* says — mark pass/fail and report it. Address any failure before marking the task complete.

5. **Keep the docs index whole** — While implementing, never edit `.midas/docs/INDEX.md` or anything under `.midas/docs/standards/`, and no plan lists them as files to change; name every document you changed under `.midas/docs/` in your report. A convention worth keeping is suggested in one line for `/agentic-midas:standards-update`, never written into a standards file here.
