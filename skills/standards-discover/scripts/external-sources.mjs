/**
 * The external sources check: what can standards discovery read beyond the
 * code in this project — pull request reviews, CI configuration, hooks?
 *
 *   node <path to this file> [--project=<dir>]
 *
 * `--project` names the project; it defaults to the current directory, so a
 * caller runs it from the project root. Exec form, no shebang, zero
 * dependencies, `node:` builtins only, Node >= 20. Every probe is a direct
 * process start with a fixed argument list, never a shell line built from
 * input, so the command is the same in bash, zsh, PowerShell and cmd.exe.
 *
 * Three sources:
 * - pull requests, readable when `origin` is an Azure DevOps repository and
 *   `az` is installed and signed in (`az account show` exits 0). Their review
 *   comments are then collected by `collect-pr-comments.sh`. A remote on
 *   another host, an `az` that is not installed, or one not signed in (or
 *   unable to reach its host) is a state this check reports, never an error;
 * - CI configuration: Azure Pipelines (`azure-pipelines*.yml` at the root,
 *   YAML under `.azuredevops/`, `build/`, `pipelines/`, `.pipelines/`),
 *   GitHub Actions, GitLab CI, Jenkins, CircleCI, Travis, Bitbucket Pipelines;
 * - pre-commit hooks: Husky (and Husky.Net), the pre-commit framework,
 *   lint-staged.
 *
 * Output: one JSON report on stdout, `{scan, pull_requests: {readable,
 * reason}, az, remote, azure_devops, ci, hooks}`. `az` is `available`,
 * `not-installed`, `not-signed-in`, or `not-checked` when origin is not an
 * Azure DevOps repository; `remote` says whether there is an `origin`;
 * `azure_devops` is `{org, project, repo}` parsed from it, or null; `ci` and
 * `hooks` list project-relative paths. `scan` is true when the CI and hooks
 * scan has anything to read; pull requests are mined apart from it. Exit 0
 * for a finished check, whatever it found; 2 for a usage error.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EXIT = { OK: 0, USAGE: 2 };

/** How long a probe may take; `az account show` may refresh its token over the network. */
const PROBE_TIMEOUT_MS = 20000;

const CI_FILES = ['.gitlab-ci.yml', 'Jenkinsfile', '.circleci/config.yml', '.travis.yml', 'bitbucket-pipelines.yml'];
const PIPELINE_DIRS = ['.azuredevops', 'build', 'pipelines', '.pipelines'];
const HOOK_FILES = ['.pre-commit-config.yaml', '.lintstagedrc', '.lintstagedrc.json', '.lintstagedrc.yml', '.lintstagedrc.yaml', '.lintstagedrc.js', '.lintstagedrc.cjs', '.lintstagedrc.mjs', 'lint-staged.config.js', 'lint-staged.config.cjs', 'lint-staged.config.mjs'];

/** Azure DevOps remotes: SSH (both hosts), HTTPS on dev.azure.com, HTTPS on <org>.visualstudio.com. */
const ADO_REMOTES = [
  /^[^@\s]+@(?:ssh\.dev\.azure\.com|vs-ssh\.visualstudio\.com):v3\/([^/]+)\/([^/]+)\/([^/]+?)\/?$/,
  /^https:\/\/(?:[^@/]+@)?dev\.azure\.com\/([^/]+)\/([^/]+)\/_git\/([^/?#]+)/,
  /^https:\/\/(?:[^@/]+@)?([^./]+)\.visualstudio\.com\/(?:DefaultCollection\/)?([^/]+)\/_git\/([^/?#]+)/,
];

/** Start `command` with `args`; null when it is not installed. */
function probe(command, args, cwd, shell = false) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: PROBE_TIMEOUT_MS, windowsHide: true, shell });
  // cmd.exe exits 9009 for a command it cannot find.
  if (result.error?.code === 'ENOENT' || (shell && result.status === 9009)) return null;
  return { status: result.error ? null : result.status, stdout: result.stdout ?? '' };
}

/** `az` is a .cmd on Windows, which Node starts only through the shell; its arguments are fixed. */
function azState(project) {
  const result = probe('az', ['account', 'show', '--output', 'none'], project, process.platform === 'win32');
  if (result === null) return 'not-installed';
  return result.status === 0 ? 'available' : 'not-signed-in';
}

function originUrl(project) {
  const result = probe('git', ['-C', project, 'remote', 'get-url', 'origin'], project);
  return result !== null && result.status === 0 ? result.stdout.trim() : '';
}

/** `{org, project, repo}` of an Azure DevOps remote URL, or null for any other. */
function azureDevOpsOf(url) {
  for (const pattern of ADO_REMOTES) {
    const match = pattern.exec(url);
    if (match) {
      const [org, project, repo] = match.slice(1).map(part => decodeURIComponent(part.replace(/\.git$/, '')));
      return { org, project, repo };
    }
  }
  return null;
}

const isFile = file => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

const isDir = dir => {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
};

const isYaml = name => /\.ya?ml$/i.test(name);

function ciFiles(project) {
  const found = [];
  for (const name of fs.readdirSync(project).sort()) {
    if (/^azure-pipelines.*\.ya?ml$/i.test(name) && isFile(path.join(project, name))) found.push(name);
  }
  for (const dir of PIPELINE_DIRS) {
    const abs = path.join(project, dir);
    if (!isDir(abs)) continue;
    for (const rel of fs.readdirSync(abs, { recursive: true }).map(String).sort()) {
      if (isYaml(rel) && isFile(path.join(abs, rel))) found.push(`${dir}/${rel.split(path.sep).join('/')}`);
    }
  }
  const actions = path.join(project, '.github', 'workflows');
  if (isDir(actions)) {
    for (const name of fs.readdirSync(actions).sort()) {
      if (isYaml(name) && isFile(path.join(actions, name))) found.push(`.github/workflows/${name}`);
    }
  }
  for (const rel of CI_FILES) if (isFile(path.join(project, ...rel.split('/')))) found.push(rel);
  return found;
}

function hookFiles(project) {
  const found = [];
  if (isDir(path.join(project, '.husky'))) found.push('.husky/');
  for (const rel of HOOK_FILES) if (isFile(path.join(project, rel))) found.push(rel);
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(project, 'package.json'), 'utf8'));
    if (manifest !== null && typeof manifest === 'object' && Object.hasOwn(manifest, 'lint-staged')) found.push('package.json (lint-staged)');
  } catch {
    // no package.json, or one that does not parse: no lint-staged there
  }
  return found;
}

function pullRequests(az, remote, azureDevOps) {
  if (!remote) return { readable: false, reason: 'the repository has no origin remote' };
  if (azureDevOps === null) return { readable: false, reason: 'origin is not an Azure DevOps repository' };
  if (az === 'not-installed') return { readable: false, reason: 'az is not installed' };
  if (az === 'not-signed-in') return { readable: false, reason: 'az is not signed in (az login), or cannot reach Azure DevOps' };
  return { readable: true, reason: 'az is signed in and origin is an Azure DevOps repository' };
}

let project = process.cwd();
for (const arg of process.argv.slice(2)) {
  if (arg.startsWith('--project=') && arg.length > '--project='.length) project = path.resolve(arg.slice('--project='.length));
  else {
    process.stderr.write('usage: node external-sources.mjs [--project=<dir>]\n');
    process.exit(EXIT.USAGE);
  }
}

const url = originUrl(project);
const remote = url !== '';
const azure_devops = azureDevOpsOf(url);
// Probe az only for an Azure DevOps origin: it is slow and means nothing elsewhere.
const az = azure_devops === null ? 'not-checked' : azState(project);
const ci = ciFiles(project);
const hooks = hookFiles(project);
const pull_requests = pullRequests(az, remote, azure_devops);
const scan = ci.length > 0 || hooks.length > 0;
process.stdout.write(`${JSON.stringify({ scan, pull_requests, az, remote, azure_devops, ci, hooks }, null, 2)}\n`);
process.exit(EXIT.OK);
