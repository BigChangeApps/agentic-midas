# Aggregation Strategy — Confidence Scoring & Deduplication

## Deduplication Rules

Group findings by `category + standard_name`. When multiple findings match:

1. **Merge evidence** — Combine all evidence items from all sources
2. **Track sources** — Note which phases contributed (config, code, docs, external)
3. **Take strongest description** — Prefer documented > config > code-inferred
4. **Preserve examples** — Combine unique examples

## Confidence Scoring

Calculate final confidence using these factors:

### Source Count (max 45 points)
- The first source: +25 points; each further unique source: +10 (config, code-patterns, documentation, pr-reviews, ci-config, pre-commit)
- Cap at 45 points (3+ sources)
- Why the first source weighs most: a small repository often has one source for a convention — its code. A pattern the code follows consistently, with several examples, scores 60–70 from that source alone and is offered for review; an inconsistent one stays below the threshold. Reaching High still takes a second source or an explicit config rule.

### Consistency (max 20 points)
- >= 90% consistency across sampled files: +20
- 70-89% consistency: +10
- < 70% consistency: +0

### Explicitness (max 15 points)
- Found in config file (explicit rule): +15
- Found in documentation (explicitly stated): +10
- Inferred from code patterns only: +5

### Evidence Strength (max 20 points)
- Per evidence item: +5 points, cap at 20 (4+ evidence items)

### PR Feedback Boost (max 10 points)
- 5+ PR reviews mention this: +10
- 3-4 PR reviews: +5

**Final score**: Sum of factors, capped at 100.

## PR Patterns Across Batches

Each PR batch reports its patterns as findings with their PR ids (`prs`). Before scoring, merge the patterns of all batches on `category + standard_name` (and close paraphrases): the PR count is the size of the **union** of their PR ids, and it replaces each batch's own confidence. Then apply the PR thresholds (5+ PRs → 70-80, 3-4 → 60-70, 2 → 50-59). A pattern seen in one PR only is not a standard: move it to the lessons.

## ADR Constraints

A constraint from an ADR (or its card in `.midas/docs/decisions/`) counts as documentation: +10 explicitness. A constraint from a superseded ADR is not a finding. When code or PR reviews contradict an accepted ADR, flag a conflict rather than picking a side.

## Lessons

Lessons are not scored. Merge them across batches when they state the same rule (keep all PR ids and the newest date). Drop a lesson when an applied standard or existing guidance states it. When two lessons contradict each other, keep the newer and note the older PR in it ("replaces the advice in PR …").

## Existing Guidance

A finding whose only source is `CLAUDE.md`, `.claude/rules/**` or a decision card (`already_documented`) is not written to `.midas/docs/standards/`: INDEX.md links the file instead. When other sources add to it (PR threads applying it, a detail it lacks), write only the addition and cite the file.

A standard this repo inherits from the home repo (`midas-standards.mjs`, any `layer` other than `repo`) is existing guidance too: a finding it already covers is dropped, or keeps only what this repo adds, written as an addition, never a copy.

## Conflict Detection

Flag conflicts when two findings for the same aspect give contradictory guidance:

- Same rule, different settings (e.g., the root `tsconfig.json` turns `strict` on and a package's own config turns it off)
- Documentation says one thing, config enforces another
- Code patterns don't match documented standards
- PR reviewers ask for something the code mostly doesn't do (often a newer convention: say so)
- A finding says the opposite of a rule already written — in this repo's `.midas/docs/standards/` or in a standard it inherits from the home repo — even when no second finding disagrees with it

Present each conflict to user with both sides and evidence; a conflict with a written rule asks which rule holds, and one with an inherited rule names its file and layer (`SKILL.md` § Phase 7).

## Confidence Categories

| Level | Range | Guidance |
|-------|-------|----------|
| High | >= 80% | Strong evidence, multiple sources. Safe to apply. |
| Medium | 60-79% | Some evidence, may need clarification. Review recommended. |
| Low | < 60% | Weak or inconsistent patterns. May indicate area needing standardization. |

## Presentation Order

1. High confidence findings (batch approval option)
2. Medium confidence findings (individual review)
3. Conflicts (resolution required)
4. Low confidence findings (informational, skip option)

## Presentation Format

Before approval prompts, present a **full summary table** grouped by confidence level. Each finding row shows:

- **Standard name** and **category**
- **Confidence score** (numeric, 0-100)
- **Sources** — all contributing sources listed (e.g., "config, code, docs"). This is key for user trust and decision-making.
- **Brief description** (one line, truncated if needed)

When drilling into individual findings (medium confidence, or user-requested drill-down), show:
- Full description and examples (preferred/avoid patterns)
- Evidence items with source attribution (which source provided each piece of evidence)
- Confidence score breakdown: show points from each factor (source count, consistency, explicitness, evidence strength, PR boost) so user understands why the score is what it is
