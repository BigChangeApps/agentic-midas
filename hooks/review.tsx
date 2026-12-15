// `/agentic-midas:review-watch --allow` lets the run publish its reviews without a yes for each one.
// Only what /review-code posts under it gets through: a new comment thread that ends with the AI mark,
// and the WaitingForAuthor vote. Approvals and every other change in Azure DevOps are still asked.

export const AI_MARK = '🤖 AI-generated review comment'

const ADO = /^mcp__(plugin_agentic-midas_)?azure-devops__/

// The prompt itself, typed by the user or fired by their /loop: never a mention inside other text.
const ALLOW_PROMPT = /^(?:\/loop(?:[ \t]+\S+)?[ \t]+)?\/(?:agentic-midas:)?review-watch(?:[ \t]+\S+)*?[ \t]+--allow(?:[ \t]|$)/

export function isReviewAllow(prompt: string): boolean {
  return ALLOW_PROMPT.test(prompt.trim())
}

type Post = { action?: unknown; content?: unknown; vote?: unknown; pullRequestId?: unknown }

// The pull request a post goes to, when it is a real id.
export function postTarget(input: unknown): number | undefined {
  const id = ((input ?? {}) as Post).pullRequestId
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : undefined
}

// Each post is checked against the same own-work rules as the queue (never the user's own, an unknown owner,
// or a pull request not open for review), so a model led astray can't publish on any other pull request.
export const MAY_POST_TIMEOUT_MS = 150_000
export const mayPostArgv = (root: string, id: number) => ['node', `${root}/skills/review-watch/queue.mjs`, 'may-post', String(id)]

export function allowsReviewPost(tool: string, input: unknown): boolean {
  if (!ADO.test(tool) || postTarget(input) === undefined) return false
  const name = tool.replace(ADO, '')
  const i = (input ?? {}) as Post

  if (name === 'repo_pull_request_thread_write')
    return i.action === 'create' && typeof i.content === 'string' && i.content.trimEnd().endsWith(AI_MARK)
  if (name === 'repo_pull_request_write') return i.action === 'vote' && i.vote === 'WaitingForAuthor'
  return false
}
