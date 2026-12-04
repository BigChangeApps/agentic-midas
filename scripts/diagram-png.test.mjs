// node --test scripts/diagram-png.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { mermaidBlocks, page } from './diagram-png.mjs'

test('takes every mermaid block and nothing else', () => {
  const md = '# Flow\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n```ts\nconst x = 1\n```\n\n```mermaid\nsequenceDiagram\n  A->>B: hi\n```\n'
  assert.deepEqual(mermaidBlocks(md), ['flowchart LR\n  A --> B', 'sequenceDiagram\n  A->>B: hi'])
  assert.deepEqual(mermaidBlocks('no diagrams here'), [])
})

test('the page escapes the source, so labels with <br/> or <script> stay Mermaid text', () => {
  const html = page('flowchart LR\n  A[x<br/>y] --> B[<script>alert(1)</script>]')
  assert.match(html, /A\[x&lt;br\/&gt;y\]/)
  assert.doesNotMatch(html, /<script>alert/)
})
