# Where the Midas files live

Skills don't assume `.midas/` sits in the current repo. They ask the resolver once, at the start, and use its paths:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/midas-paths.mjs [--cwd DIR]
```

It prints JSON:

| Field | Meaning |
|---|---|
| `mode` | `home` when a home repo was found, otherwise `repo` |
| `repo` | the code repo's root, or `null` when the session runs in the home repo itself |
| `home` | the home repo's root, or `null` |
| `homeSource` | how the home was found: `env` (`MIDAS_HOME`), `repo-config` (`home:` in the repo's `.midas/config.yml`), `cwd` (the session runs inside it), or `null` |
| `tasks` | where task folders go (`<tasks>/development/…`, `<tasks>/research/…`): the home's `.midas/tasks` when there is a home, otherwise the repo's |
| `legacyTasks` | the code repo's own `.midas/tasks` when there is a home and that folder exists (task folders from before the home), otherwise `null` |
| `tasksShared` | whether task folders are committed: `tasks_shared: true` in the config next to `tasks` (the home's in home mode) |
| `docs` | the code repo's `.midas/docs` (its standards, decisions, review lessons), or `null` without a code repo |
| `homeDocs` | the home's `.midas/docs` (shared across repos), or `null` |
| `config` | the `.midas/config.yml` to read options from: the code repo's, or the home's without one |
| `repoName` | the code repo's name in the home's `.midas/repos.json`, matched by its `origin` remote, or `null` |
| `stack` | that entry's stack (`dotnet`, `dotnet-framework`, `react`, `sql`), or `null` |
| `warnings` | reasons a configured home was ignored, or the repo is missing from the map; show them to the user |

## Task folders

Every skill that creates or looks up a task folder runs the resolver once, at the start, and shows its `warnings` once. Then:

- **New folders go under `tasks`.** Every `.midas/tasks/…` path a skill names means `<tasks>/…`.
- **Existing folders** (to resume a task, or to skip work already done) are looked up under `tasks`, then under `legacyTasks`. A folder found under `legacyTasks` is resumed where it is; don't move it. A task path the user passes is tried the same way, then as given.
- **Repos.** In home mode the task folder lives in another repo than the code. Record the repos the task changes as `task.repos` in its `orchestrator-state.yml`, by name, never by where they are cloned:
  - A repo in the map: `{name, base}`, with `name` as in `.midas/repos.json` (`repoName` for the current repo).
  - A repo the map lacks: `{name, remote, base}`, with `remote` its `origin` URL. Suggest adding it to the map.
  - Find a repo's clone at the start of every run, on this machine: `node ${CLAUDE_PLUGIN_ROOT}/scripts/midas-repos.mjs locate "<name>"` and take the first of its `dirs`. For a repo the map lacks, take the clone `midas-repos.mjs check` lists as **Not in the map** with that remote. No clone: give the clone line and ask before going on.
  - A state written before this rule may still hold a `path`. Use it when the folder exists and its `origin` is that repo, and drop it from the file at the next write.
- **No machine paths in a task folder.** The folder is committed and read on other machines, so no file in it (state, spec, plan, reports, journal) holds an absolute path, a home directory or a user name. Write a path relative to the task folder, or as `<repo name>:<path in that repo>` (`BigChange.Automation:src/BigChange.Automation.Service/Program.cs`). Subagents get absolute paths in their brief, and are told to write them back this way.
- **Paths written into a repo's files** (decision cards, PR descriptions) are relative to the repo that holds the folder. A folder in the home is written as `home:.midas/tasks/…`.
- **Committing** follows `tasksShared`. When false, task folders are never staged. When true, in repo mode the task folder is staged with the code, as before. A folder resumed under `legacyTasks` follows the code repo's own rules instead: stage it with the code only when that repo's `.midas/config.yml` says `tasks_shared: true` and git doesn't ignore it (`git check-ignore -q <folder>` fails). In home mode it is never staged with the code: commit it in the home repo on its own (`git -C <home> add <folder>`, then `docs: #<id> <slug>` or the home's own commit rules), after the same `AskUserQuestion` yes as the code commit. Before staging, run `grep -rlF "$HOME" <folder> --exclude=dashboard.html --exclude=dashboard-data.js`: rewrite every hit as the rule above says, and stage only when it prints nothing. Push the home only when the user says so. The dashboard files (`dashboard.html`, `dashboard-data.js`) stay unstaged either way.
- **Permissions.** In home mode the task folder is outside the session's repo, so Claude Code asks before each write there unless the home is in the user's `permissions.additionalDirectories`. When a write to it is refused, say that and how to add it; don't fall back to the repo's `.midas/tasks`.

## Where the work runs

A builder (`/develop`, `/quick-bugfix`, and `/deliver` through them) runs wherever the session is: in the home (where `/start` runs it), in the folder that holds the clones, or in a code repo. It never assumes the session's folder is the repo it changes.

- **The repos in scope** come from `/start`'s answer when it ran earlier in this session, or from `task.repos` when a task resumes. Otherwise, in a code repo that repo is in scope (`repoName`). In the home, find them from the item as `/start`'s step 3 does, and confirm them with AskUserQuestion.
- **Work in each repo's clone.** Find it with `midas-repos.mjs locate "<name>"` (the first of its `dirs`). Then:
  - read that repo's `CLAUDE.md`, `.claude/rules/**` and `.midas/docs/INDEX.md` there;
  - resolve its standards with `midas-standards.mjs --paths --cwd <clone>`;
  - run every git, `az`, build and test command there: `git -C <clone> …`, or `cd <clone> && …` inside the one command.

  Give each subagent the clone it works in.
- **One task per checkout.** Several sessions may run at once, each on its own item, but a checkout holds one branch. `locate` lists every checkout of the repo next to the home, worktrees included, in `checkouts` with its `branch` and whether it is `dirty`.
  - **Which checkout.** When the task has a `task.branch`, work in the checkout on that branch. Otherwise take the first of `dirs` when it is clean and on the base branch.
  - **Busy.** A checkout is busy when it is dirty or on another task's branch: another session, or unfinished work. Never switch, stash or reset it. Ask with AskUserQuestion: give this task its own worktree next to the clones (Recommended), or stop. The worktree is `git -C <clone> worktree add <folder that holds the clones>/<folder>-<id> -b <task branch> origin/<base>`, after `git -C <clone> fetch origin <base>`. It has the same remote, so `locate` finds it again on resume, and the task folder still records only the branch.
  - **Clean up** after the PR merges: `git -C <clone> worktree remove <worktree>`. Say so in the final summary; never remove one yourself.
  - **One session per item.** Two sessions on the same item write the same task state. When the task's state was updated in the last few minutes by a run that hasn't ended, say so and ask before going on.
- **Access.** Each clone must be inside the session's working directories, or Claude Code asks before every write and command there. The setup adds the folder that holds the clones to `permissions.additionalDirectories`, which covers the home and every repo. When a clone is outside, say once to run `/add-dir <folder that holds the clones>` or to add it to the settings, and go on when it is.
- **What a session elsewhere doesn't load.** A repo's own `.claude/` settings, hooks and MCP servers load only in a session started in that repo. When the work needs one of them (the repo's `CLAUDE.md` or `.claude/settings.json` names a hook or MCP server the change relies on), say so and give the line that starts the command in that repo instead.

## Standards cascade

Standards come in three layers, from the most general: the home's `.midas/docs/standards/all/`, the home's `.midas/docs/standards/<stack>/` (the repo's `stack` in `repos.json`), and the repo's own `.midas/docs/standards/`. Each layer keeps the repo layout, `<category>/<name>.md`, and that relative path is the key:

- A file with the same key in a later layer replaces the earlier one whole. To change a shared rule for one repo, copy the file to the same path in the repo and edit it there.
- `standards_exclude` in the repo's `.midas/config.yml` drops inherited keys this repo doesn't follow:

  ```yaml
  standards_exclude:
    - process/pull-requests.md
  ```

- Without a home there is only the repo layer; a repo missing from `repos.json` gets no stack layer, and a warning.

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/midas-standards.mjs [--cwd DIR]          # JSON: layers, standards (key, layer, path), overridden, excluded, warnings
node ${CLAUDE_PLUGIN_ROOT}/scripts/midas-standards.mjs [--cwd DIR] --paths  # the winning files, one per line; warnings on stderr
```

`/standards-discover` (and so `/init`) reads the inherited layers first: it drops findings they already cover, never writes a file at an inherited key unless the user picks that, and lists generic findings as candidates for the home instead of writing there.

The repo's `.midas/docs/INDEX.md` still describes its own standards; skills add every winner `--paths` prints to `standards_sources`, so an inherited file and a repo file the index missed both get in. Rules that conflict across differently named files are not resolved by the script: the repo's own standard wins.

## How the home is found

1. `MIDAS_HOME` (per developer, `~` allowed).
2. The current repo, when it is the home.
3. `home:` in the code repo's `.midas/config.yml`, relative to the repo root (for teams that clone repos side by side).

A folder counts as the home only when its `.midas/config.yml` has `role: home`. A missing folder or one without that line becomes a warning, and the resolver tries the next source; with none left it falls back to the repo's own `.midas/`.

Outside any git repo and without a home, it exits 1 with the reason on stderr: tell the user, and stop.

## The repo map

The home's `.midas/repos.json` lists every code repo: `name`, `folder` (where to clone it, next to the home), `remote`, `stack`, `baseBranch` and a one-line `summary`. A clone is recognised by its `origin` remote, in SSH or HTTPS form, never by its folder name.

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/midas-repos.mjs check            # repos you lack, extra clones, clones the map doesn't know
node ${CLAUDE_PLUGIN_ROOT}/scripts/midas-repos.mjs render --write   # regenerate the Repos section of the home's CLAUDE.md
node ${CLAUDE_PLUGIN_ROOT}/scripts/midas-repos.mjs render --check   # exit 1 when CLAUDE.md is out of date with the map
node ${CLAUDE_PLUGIN_ROOT}/scripts/midas-repos.mjs locate <name|folder|remote>   # JSON: the map entry and its local clones (dirs), the map's folder first
```
