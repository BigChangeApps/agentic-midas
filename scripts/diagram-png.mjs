// Renders each ```mermaid block of a Markdown file to a PNG with headless Chrome or Edge, and with --pr attaches the PNGs
// to an Azure DevOps pull request, because PR descriptions and work item comments there don't render Mermaid.
//
//   node diagram-png.mjs <diagrams.md> [--pr <repo>/<pull request id>]
//
// Prints one line per diagram: the PNG path, or with --pr a Markdown image line to paste into the PR description.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { flagValue, runCli } from './cli.mjs'

// The library loads from the CDN; the diagram itself never leaves this machine.
const MERMAID = 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js'
// shortcut: macOS browser paths only, like standup-rota; add Linux/Windows ones if someone there needs it.
const BROWSERS = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
const ADO = 'https://dev.azure.com/bigchange/BigChange'
// The Azure DevOps resource id that `az account get-access-token` needs.
const ADO_RESOURCE = '499b84ac-1321-427f-aa17-267ca6975798'
const PAD = 16

export function mermaidBlocks(markdown) {
  return [...markdown.matchAll(/^```mermaid[^\n]*\n([\s\S]*?)^```/gm)].map(m => m[1].trim())
}

const escapeHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// Writes the diagram's natural size into the title, so the first pass can read it and the second size the window to it.
export function page(source) {
  return `<!doctype html><meta charset="utf-8"><title>rendering</title>
<style>body{margin:0;background:#fff}#d{padding:${PAD}px;width:max-content}</style>
<div id="d"><pre class="mermaid">${escapeHtml(source)}</pre></div>
<script src="${MERMAID}"></script>
<script>
mermaid.initialize({ startOnLoad: false, theme: 'default', securityLevel: 'strict' })
mermaid.run().then(() => {
  const svg = document.querySelector('#d svg')
  const box = svg.viewBox.baseVal
  svg.setAttribute('width', box.width)
  svg.setAttribute('height', box.height)
  svg.style.maxWidth = 'none'
  document.title = Math.ceil(box.width + 2 * ${PAD}) + 'x' + Math.ceil(box.height + 2 * ${PAD})
}).catch(e => { document.title = 'error: ' + e.message })
</script>`
}

function render(browser, html, png) {
  const url = pathToFileURL(html).href
  const common = ['--headless', '--hide-scrollbars', '--virtual-time-budget=15000']
  const dom = execFileSync(browser, [...common, '--dump-dom', url], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  const title = /<title>([^<]*)<\/title>/.exec(dom)?.[1] ?? ''
  const size = /^(\d+)x(\d+)$/.exec(title)
  if (!size) {
    throw new Error(title.startsWith('error') ? `Mermaid ${title} in ${html}` : `Mermaid didn't render ${html}: is ${MERMAID} reachable?`)
  }

  execFileSync(browser, [...common, '--force-device-scale-factor=2', `--window-size=${size[1]},${size[2]}`, `--screenshot=${png}`, url], {
    stdio: 'ignore',
  })
}

async function attach(png, pr) {
  const [repo, id] = pr.split('/')
  if (!repo || !/^\d+$/.test(id ?? '')) throw new Error(`--pr takes <repo>/<pull request id>, not ${pr}.`)

  const token = execFileSync('az', ['account', 'get-access-token', '--resource', ADO_RESOURCE, '--query', 'accessToken', '-o', 'tsv'], {
    encoding: 'utf8',
  }).trim()
  const url = `${ADO}/_apis/git/repositories/${encodeURIComponent(repo)}/pullRequests/${id}/attachments/${basename(png)}?api-version=7.1`
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
    body: readFileSync(png),
  })
  if (!res.ok) throw new Error(`Attaching ${basename(png)} to ${repo} !${id} failed: ${res.status} ${await res.text()}`)

  return (await res.json()).url
}

async function main(args) {
  const file = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--pr')
  if (!file) throw new Error('Usage: node diagram-png.mjs <diagrams.md> [--pr <repo>/<pull request id>]')
  const pr = flagValue(args, '--pr')

  const blocks = mermaidBlocks(readFileSync(file, 'utf8'))
  if (!blocks.length) throw new Error(`No \`\`\`mermaid blocks in ${file}.`)
  const browser = BROWSERS.find(existsSync)
  if (!browser) throw new Error('No Chrome or Edge found to render the diagrams.')

  const dir = join(dirname(resolve(file)), 'diagrams')
  mkdirSync(dir, { recursive: true })
  for (const [i, source] of blocks.entries()) {
    const name = blocks.length === 1 ? 'how-it-works' : `how-it-works-${i + 1}`
    const html = join(dir, `${name}.html`)
    const png = join(dir, `${name}.png`)
    writeFileSync(html, page(source))
    render(browser, html, png)
    console.log(pr ? `![How it works${blocks.length === 1 ? '' : ` ${i + 1}`}](${await attach(png, pr)})` : png)
  }
}

await runCli(import.meta.url, main)
