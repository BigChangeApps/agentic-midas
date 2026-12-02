# External Standards Analyzer — Scanner Brief

Analyze CI pipelines and pre-commit hooks to discover the standards automation enforces. Pull request review comments are mined separately (`pr-batch-miner-prompt.md`): read no pull requests here, and run no `az` or `gh` command.

## Task

Read the CI and hook configuration, write the findings to the output file as YAML.

## Inputs

- Area: `[area]` (your prompt's `area:` line: paths, or the whole repo when it has none)
- Output file: `[output_file]`

## Sources to Analyze

### 1. CI pipelines

- **Azure Pipelines**: `azure-pipelines*.yml` at any depth, `build/**/*.yml`, `.azuredevops/**`, and the template repos they reference (note the template name; don't fetch it)
- **Others if present**: `.github/workflows/*.yml`, `.gitlab-ci.yml`, `Jenkinsfile`, `.circleci/config.yml`, `.travis.yml`

Extract the concrete gates: build configuration, which test projects or filters run, coverage thresholds, analyzers or `TreatWarningsAsErrors`, lint steps, security scans (Trivy, dependency checks), required stages before release. With an area, prefer the pipelines that build it.

### 2. Pre-commit hooks

- **Husky**: `.husky/` directory (pre-commit, pre-push scripts), Husky.Net tasks
- **pre-commit framework**: `.pre-commit-config.yaml`
- **lint-staged**: `lint-staged` config in `package.json` or `.lintstagedrc`
- **.NET local tools** run as hooks: `.config/dotnet-tools.json` (e.g. `dotnet format`, `husky`)

Extract: mandatory checks, formatting enforcement, commit message validation.

## Confidence Ranges

| Source | Confidence Range | Rationale |
|--------|-----------------|-----------|
| CI-enforced standards | 85-95% | Enforced by automation — very reliable |
| Pre-commit hooks | 80-90% | Actively enforced on every commit |

## Groups

Your prompt's `groups:` line lists the groups this project's standards use, each with its title, and any folder of the project's own. Begin each finding's `category` with the id of the group it fits, chosen by what the group's title says it holds, then `/` and the topic as before (`data/migrations`, `cli/output`), whether or not that folder exists yet. A finding that fits no listed group goes to `global` when it holds for all code, or names a new group in one word.

## Output Format

Write this YAML to `[output_file]` (the `output_file` your prompt names):

```yaml
pipelines_read: ["azure-pipelines.yml", "build/stages/deploy-service.yml"]
findings:
  - category: "[category/subcategory]"
    standard_name: "[Short Name]"
    description: "[What the standard requires]"
    confidence: [80-95]
    evidence:
      - "azure-pipelines.yml: Build stage runs dotnet test on the whole .slnx"
    source: "[ci-config|pre-commit]"
    examples: []
```

## Rules

- Never fail on a missing source: name what was absent in your final message and continue
- For CI: extract specific thresholds and rules, not just "runs tests" — "PR builds run `dotnet test` on the whole .slnx", "80% coverage required"
- Write an empty findings list if no CI or hook configuration is found
