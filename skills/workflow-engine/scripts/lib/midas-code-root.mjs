/**
 * Midas: where a run's code is (not in upstream maister).
 *
 * Upstream measures a run's change in the git repository that holds its
 * folder. A Midas task folder can sit in the home repo (the home's
 * `.midas/tasks/…`, beside the clones it changes), so measuring there would
 * read the home, not the code. A run names its repos in `task.repos`
 * (`{name, base}`, or `{name, remote, base}` for a repo the home's map lacks;
 * `reference/midas-paths.md`, *Task folders*); in a home, the code root is the
 * local clone of the first of them, found the way `midas-repos.mjs locate`
 * finds it. Everywhere else the project root is the code root, as upstream.
 *
 * The engine reads git (base commit, review brief, findings, base moves), the
 * project profile and the design context from the code root.
 *
 * shortcut: only the first repo of `task.repos` is measured; the others are
 * reviewed from their own `git diff` (development.md, *Verification*). Upgrade
 * when several-repo runs need the engine's measured brief for every repo.
 */

import fs from 'node:fs';
import path from 'node:path';

import { clonesWithRemote, locateRepo } from '../../../../scripts/midas-repos.mjs';
import { resolveStandards } from '../../../../scripts/midas-standards.mjs';
import { isPlainObject, parse } from './state-read.mjs';

const MAP = path.join('.midas', 'repos.json');

/** Whether the folder is a Midas home: it holds the repo map. */
function isHome(root) {
  return fs.existsSync(path.join(root, MAP));
}

/**
 * The folder the run's code is in: the project root, or in a home the clone of
 * `task.repos[0]`. Null when the run is in a home, names a repo, and no clone
 * of it is next to the home: measuring the home instead would report no change.
 */
export function codeRoot(projectRoot, task) {
  if (projectRoot === null || !isHome(projectRoot)) return projectRoot;
  const first = isPlainObject(task) && Array.isArray(task.repos) ? task.repos[0] : null;
  if (!isPlainObject(first) || typeof first.name !== 'string' || first.name === '') return projectRoot;
  return cloneOf(projectRoot, first);
}

/** The clone of one `task.repos` entry next to the home, or null. */
function cloneOf(home, repo) {
  try {
    const dirs = typeof repo.remote === 'string' && repo.remote !== ''
      ? clonesWithRemote(home, repo.remote)
      : locateRepo(home, repo.name).dirs;
    return dirs[0] ?? null;
  } catch {
    return null;
  }
}

/** Every `.md` file under a folder, sorted; none when it is absent. */
function markdownUnder(dir) {
  try {
    return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
      .map(entry => path.join(entry.parentPath ?? entry.path, entry.name))
      .sort();
  } catch {
    return [];
  }
}

/**
 * The `run-context` block a Midas run's delegates read their standards from:
 * per repo of `task.repos` (outside a home, the project root is the first
 * repo's clone), its clone and the files that bind work there — the
 * standards cascade's winners (`scripts/midas-standards.mjs`: home `all/`,
 * home `<stack>/`, then the repo's own), the repo's `CLAUDE.md` and
 * `.claude/rules/**`, and its `.midas/docs/INDEX.md`, which maps its decision
 * cards and review lessons. Absolute paths, printed per call and never stored
 * in the task folder. No lines for a run with nothing to list.
 */
export function standardsLines(projectRoot, task) {
  const repos = isPlainObject(task) && Array.isArray(task.repos) ? task.repos.filter(r => isPlainObject(r) && typeof r.name === 'string') : [];
  if (!repos.length) return [];
  const home = projectRoot !== null && isHome(projectRoot) ? projectRoot : null;
  // Outside a home the run sits in its one repo, so the project root is its clone.
  const targets = home === null
    ? [{ name: repos[0].name, clone: projectRoot }]
    : repos.map(repo => ({ name: repo.name, clone: cloneOf(home, repo) }));
  const lines = [];
  for (const { name, clone } of targets) {
    if (clone === null) {
      lines.push(`- ${name}: no clone found next to the home; find it with midas-repos.mjs locate before working there`);
      continue;
    }
    const files = new Set();
    try {
      // The home holding the run is the clone's home, whether or not the clone's config names it.
      const env = home === null ? process.env : { ...process.env, MIDAS_HOME: home };
      for (const standard of resolveStandards({ cwd: clone, env }).standards) files.add(standard.path);
    } catch {
      // No resolvable cascade: the repo's own guidance below still binds.
    }
    for (const file of [path.join(clone, 'CLAUDE.md'), ...markdownUnder(path.join(clone, '.claude', 'rules')), path.join(clone, '.midas', 'docs', 'INDEX.md')]) {
      if (fs.existsSync(file)) files.add(file);
    }
    lines.push(`- ${name} (${clone}):`, ...[...files].map(file => `  - ${file}`));
  }
  return lines.length ? ['standards (read-only; per repo, follow the list of the repo you change):', ...lines] : [];
}

/** `codeRoot` for a run named by its folder: its `task` read from the state file there. */
export function codeRootOfRun(runDir, projectRoot) {
  let task = null;
  try {
    task = parse(fs.readFileSync(path.join(runDir, 'orchestrator-state.yml'), 'utf8'))?.task ?? null;
  } catch {
    // No state yet, or unreadable: the run names no repo.
  }
  return codeRoot(projectRoot, task);
}
