# PR Review Miner — Scanner Brief

Read one batch of human review comments from completed pull requests and pull out two things: the **conventions** reviewers ask for (candidate standards) and the **lessons** — domain knowledge, pitfalls and design rules a reviewer had to point out, even once.

## Inputs

Each placeholder below takes the line of the same name in your prompt.

- Batch file: `[batch_file]` — JSON lines: `pr`, `date`, `title`, `thread`, `status` (`fixed`, `closed`, `active`, `wontFix`, `byDesign`, …), `file`, `line`, `author`, `reply` (false = the thread's opening comment), `text`
- Batch number: `[batch_number]`
- PR link: `https://dev.azure.com/[org]/[project]/_git/[repo]/pullrequest/<pr>`
- Existing guidance to skip: `[existing_guidance]` (CLAUDE.md, `.claude/rules/**`, `.midas/docs/` files and the standards this repo inherits from the home repo — read them first)
- Output file: `[output_file]`

Read the whole batch file. Read a thread's replies with its opening comment: the reply often says how it was settled ("Fixed in 7748c514", "agreed, but not here"). The batch file is the only source: never call `az`, `gh` or `git` for more.

## What counts

**Pattern** — a convention asked for in general terms, reusable on any change: "use Shouldly", "no null guards on injected deps", "name tests Method_ShouldX_WhenY", "validators cap text at the legacy column width". Record every PR where it appears.

**Lesson** — knowledge a future change in the same area needs, even from one PR:
- domain rules and invariants ("ExpiryDate is a calendar date at midnight UTC, so compare dates, not instants")
- concurrency and ordering traps ("an edit that lands during a send can put BigWeb back to Draft")
- data and sync facts ("`IX_Quote_LegacyInvoiceId` is unique only where `DeletionDate IS NULL`")
- testing gaps that recur ("cover the 404 for another customer's quote")
- security or access assumptions ("these endpoints rely on the private ALB and an unguessable UID")

Write each lesson as a rule for the next change, not as a story of the PR: "When X, do Y, because Z."

**Skip**: approvals, "LGTM", questions answered without a change, typos, formatting nits, comments that only restate the PR description, anything already stated in `[existing_guidance]` (unless the thread adds a detail it lacks — then record only the detail), comments about the review tooling itself.

**Weigh by outcome**: a thread `fixed`/`closed` or with an agreeing reply is evidence the team accepted it; `wontFix`/`byDesign` means the team rejected it — record it as a lesson only when the rejection itself teaches something ("we accept X because Y"), and say so.

## Module

Give every pattern and lesson a `module` from the file path: the feature module or layer folder (`Quotes`, `JobFinances`, `Shared`, `Invoices`, `test`, `dms`, `tf`, `build`, …) or, outside such a structure, the top folder. Use `general` when it applies everywhere.

## Groups

Your prompt's `groups:` line lists the groups this project's standards use, each with its title, and any folder of the project's own. Begin each pattern's `category` with the id of the group it fits, chosen by what the group's title says it holds, then `/` and the topic (`testing/assertions`, `backend/validation`), whether or not that folder exists yet. A pattern that fits no listed group goes to `global` when it holds for all code, or names a new group in one word.

## Confidence

Set each pattern's `confidence` from the number of PRs in this batch that ask for it: 5+ → 70-80, 3-4 → 60-70, 2 → 50-59, 1 → 40. Aggregation merges the batches and scores again from the union of their PR ids, so a pattern seen in one PR here is still reported.

## Output

Write this YAML to `[output_file]` (the `output_file` your prompt names). The patterns are the `findings:` list, in the shape every scanner writes; the lessons are a list of their own:

```yaml
batch: [batch_number]
prs_read: 0                # distinct PRs in the batch
comments_read: 0
findings:
  - category: "testing/assertions"
    standard_name: "Short Name"
    description: "What the convention requires, 1-3 sentences"
    confidence: 70
    source: "pr-reviews"
    module: "general"
    prs: [67516, 67650]
    evidence:
      - "PR 67516 test/.../SendQuoteEmailTests.cs: \"No 404 test for a quote that belongs to another customer\" (fixed) https://dev.azure.com/..."
    examples: []
lessons:
  - module: "Quotes"
    topic: "concurrency"   # domain | concurrency | data-sync | testing | security | performance | api | infra | other
    lesson: "When a PUT and a send overlap, … because …"
    paths: ["src/BigChange.JobFinance/Quotes/Domain/Entities/Quote.cs"]
    prs: [67516]
    date: "2026-10-20"     # newest PR date for this lesson
    outcome: "fixed"       # fixed | rejected | open
    evidence: "PR 67516 Quote.cs: \"An edit that lands during a send can put BigWeb back to Draft\" (fixed) https://dev.azure.com/..."
```

With nothing to report, write `findings: []` and `lessons: []`.

## Rules

- Every pattern and lesson cites at least one PR comment with its link. Never write a lesson the comments don't support.
- Quote briefly (under 25 words); don't copy whole threads.
- Merge duplicates inside the batch: one pattern or lesson, all its PRs.
- Paths are repo-relative, without the leading `/`.
- Read only. Write nothing but `[output_file]`.
