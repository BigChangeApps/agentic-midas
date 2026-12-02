# CLAUDE.md Documentation Section Template

`/agentic-midas:init` appends this section to the end of the repo's `CLAUDE.md`, and only after the user says yes (docs-manager, Manage CLAUDE.md Integration). Never rewrite, reorder or trim what is already in `CLAUDE.md`. Verify the INDEX.md path is correct and the file exists before adding, reading the path from the folder the instructions file sits in.

```markdown
## Midas docs and standards

Before writing or changing code — also for quick requests outside a `/agentic-midas:*` workflow:

1. Read @.midas/docs/INDEX.md. It maps the team's standards by domain, the tech stack and architecture docs, the decision cards, the reviewers' lessons and the repo's other guidance.
2. Open the files it points to that fit the task; the index alone is not enough.
3. Follow the standards. If one conflicts with the task, ask.
4. Never edit INDEX.md: agentic-midas maintains it. Change the source document instead, and say which documents you changed.

When the work shows something the next change should know — a convention, a pitfall met, an important fact about the code — that no standard or project document holds yet, suggest it in one line: the rule, why it matters, where it applies. Prefer nothing over restating an existing standard or something true only for this change; a decision or a fact about the system belongs in a project document under `.midas/docs/project/`. When the user agrees, run `/agentic-midas:standards-update` with it — it asks where to put it, so do not ask again first.
```
