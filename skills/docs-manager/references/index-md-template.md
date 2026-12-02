# INDEX.md Template

The shape Refresh INDEX.md writes `.midas/docs/INDEX.md` in. Sections follow the directory as it is — never a hardcoded file list — and each entry follows the entry rules in `SKILL.md` (Refresh INDEX.md): a heading naming the document and its path, then one or two sentences on what it is for and when to open it. An entry never holds the document's content.

```markdown
<!-- Maintained by agentic-midas — edit the source documents, not this file. -->
# Documentation Index

A map of this project's documentation: one entry per file, saying what it is for and when to open it. Open the files themselves; an entry never holds their content.

**Area**: [paths from .midas/config.yml `area`, or "whole repo"]

## Project documentation

### Tech Stack (`project/tech-stack.md`)
[What question it answers]. Open when [the situation that needs it].

### Architecture (`project/architecture.md`)
[What question it answers]. Open when [the situation that needs it].

## Project documentation: [folder]

### [Title] (`[folder]/[file].md`)
[What question it answers]. Open when [the situation that needs it].

## Standards: [folder]

### [Title] (`standards/[folder]/[file].md`)
[What code or task it governs]. Read in full before: [topic], [topic], [topic].

[... one Standards section per folder under standards/, sub-folders included ...]

## Decisions

### Decisions (`decisions/INDEX.md`)
[What the decision cards record]. Read in full before: [topic], [topic], [topic].

## Review lessons

### [Module] — review lessons (`knowledge/review-lessons/[module].md`)
What reviewers had to point out in [module]. Read in full before: [topic], [topic], [topic].

## Existing sources

- `CLAUDE.md` — [what it covers]
- `.claude/rules/[...]` — [what each covers]
- `adr/` — [what the ADRs cover; left out once the ADRs were rehomed into task folders]
```

- **Project documentation** sections hold every document outside `standards/`, `decisions/` and `knowledge/review-lessons/`: `project/` and the top-level files under "Project documentation", then one "Project documentation: <folder>" section per other folder. The workflows' intake reads its project documents from these sections.
- **Standards** sections run one per folder, `standards/backend/storage/` apart from `standards/backend/`.
- **Decisions** holds the one entry for `decisions/INDEX.md`; the cards themselves have no entry, since that index maps them. Left out when there is no `decisions/` folder.
- **Review lessons** holds one entry per module file. Left out when there is no `knowledge/review-lessons/` folder.
- **Existing sources** lists, as bullets and never as entry headings, the repo's guidance outside `.midas/docs/` that still applies; standards here don't repeat it. Left out when there is none.
- **Header comment, intro and Area line** stay as written; the Area line changes only when `area` in `.midas/config.yml` does. No "how to use" or "how to update" guidance goes in the index: it is imported into every session, and the only thing that updates it is a refresh.
