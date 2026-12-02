// node --test skills/workflow-engine/scripts/lib/midas-code-root.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { codeRoot, standardsLines } from './midas-code-root.mjs'

const PAYMENTS = {
  name: 'BigChange.Payments',
  folder: 'payments',
  remote: 'git@ssh.dev.azure.com:v3/bigchange/BigChange/BigChange.Payments',
  stack: 'dotnet',
  baseBranch: 'main',
  summary: 'Stripe payments service.',
}

function clone(dir, remote) {
  mkdirSync(dir, { recursive: true })
  execFileSync('git', ['init', '-q'], { cwd: dir })
  if (remote) execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: dir })
  return dir
}

function homeWithMap(repos) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'midas-code-root-')))
  const home = clone(join(root, 'home'))
  mkdirSync(join(home, '.midas', 'docs', 'standards', 'all', 'global'), { recursive: true })
  writeFileSync(join(home, '.midas', 'config.yml'), 'role: home\n')
  writeFileSync(join(home, '.midas', 'repos.json'), JSON.stringify({ repos }))
  writeFileSync(join(home, '.midas', 'docs', 'standards', 'all', 'global', 'naming.md'), '# Naming\n')
  return home
}

test('in a home, the code root is the clone of the first repo the run names', () => {
  const home = homeWithMap([PAYMENTS])
  const payments = clone(join(home, '..', 'payments'), PAYMENTS.remote)

  assert.equal(codeRoot(home, { repos: [{ name: 'BigChange.Payments', base: 'main' }] }), payments)
})

test('a repo the map lacks is found by its remote', () => {
  const home = homeWithMap([PAYMENTS])
  const other = clone(join(home, '..', 'other'), 'git@ssh.dev.azure.com:v3/bigchange/BigChange/Other')

  assert.equal(codeRoot(home, { repos: [{ name: 'Other', remote: 'git@ssh.dev.azure.com:v3/bigchange/BigChange/Other', base: 'main' }] }), other)
})

test('in a home, a named repo with no clone is null rather than the home', () => {
  const home = homeWithMap([PAYMENTS])

  assert.equal(codeRoot(home, { repos: [{ name: 'BigChange.Payments', base: 'main' }] }), null)
})

test('outside a home, or with no repos named, the project root is the code root', () => {
  const repo = clone(realpathSync(mkdtempSync(join(tmpdir(), 'midas-code-root-repo-'))))
  const home = homeWithMap([PAYMENTS])

  assert.equal(codeRoot(repo, { repos: [{ name: 'BigChange.Payments', base: 'main' }] }), repo)
  assert.equal(codeRoot(home, { title: 'no repos' }), home)
  assert.equal(codeRoot(home, null), home)
})

test('standards lines list each repo with the inherited and its own standards', () => {
  const home = homeWithMap([PAYMENTS])
  const payments = clone(join(home, '..', 'payments'), PAYMENTS.remote)
  mkdirSync(join(payments, '.claude', 'rules'), { recursive: true })
  writeFileSync(join(payments, 'CLAUDE.md'), '# Payments\n')
  writeFileSync(join(payments, '.claude', 'rules', 'tests.md'), '# Tests\n')

  const lines = standardsLines(home, { repos: [{ name: 'BigChange.Payments', base: 'main' }, { name: 'Gone', remote: 'git@x:gone', base: 'main' }] })

  assert.match(lines[0], /^standards \(read-only/)
  assert.ok(lines.includes(`- BigChange.Payments (${payments}):`))
  assert.ok(lines.includes(`  - ${join(home, '.midas', 'docs', 'standards', 'all', 'global', 'naming.md')}`))
  assert.ok(lines.includes(`  - ${join(payments, 'CLAUDE.md')}`))
  assert.ok(lines.includes(`  - ${join(payments, '.claude', 'rules', 'tests.md')}`))
  assert.match(lines.at(-1), /^- Gone: no clone found/)
  assert.deepEqual(standardsLines(home, { title: 'no repos' }), [])
})
