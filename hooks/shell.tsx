// Shell commands that change Azure DevOps or post to Slack. The mod asks about them as it does about the MCP write
// tools, so `az` and `curl` are no way around "changes need your OK".
// Known limit: a URL kept in a variable set by an earlier command, or a script that calls the API itself, isn't seen.
export type ShellWrite = 'ado' | 'slack'

const ADO_HOST = /\bdev\.azure\.com\b|\.visualstudio\.com\b/i
const SLACK_HOST = /\bhooks\.slack\.com\b|\bslack\.com\/api\b/i
const ANY_URL = /https?:\/\//i

// Subshells start a command too: `ID=$(az repos pr create …)`.
const SEGMENTS = /&&|\|\||;|\||\n|\$\(|`|\(/
const LINE_CONTINUATION = /\\\r?\n/g
const ASSIGNMENT = /^\w+=/
const WRAPPERS = new Set(['sudo', 'command', 'env', 'time', 'xargs', 'exec', 'nohup'])

const AZ_GROUPS = new Set(['boards', 'repos', 'pipelines', 'artifacts', 'devops'])
// The last word before the first flag. Anything else in those groups (create, update, set-vote, run, add, …) changes ADO.
const AZ_READS = new Set(['show', 'list', 'query', 'download', 'checkout', 'configure', 'login', 'logout', 'wait'])
const READ_METHOD = /^(get|head|options)$/i

const HTTP_TOOL = /^(curl|wget|http|https|xh|invoke-restmethod|invoke-webrequest|irm|iwr)$/i
const HTTPIE = /^(http|https|xh)$/i
const CHANGING_METHOD = /(?:^|\s)(?:-X\s*|--request[=\s]\s*|--method[=\s]\s*|-Method\s+)["']?(?:POST|PUT|PATCH|DELETE)\b/i
// Case matters: curl's `-F` sends a form, `-f` only fails quietly.
const BODY_FLAG =
  /(?:^|\s)(?:-d(?=[=\s@'"{]|$)|(?:--data[\w-]*|--json|-F|--form[\w-]*|-T|--upload-file|--post-data|--post-file|--body-data|--body-file|-Body|-InFile)(?=[=\s]|$))/
const BARE_METHOD = /\s(?:POST|PUT|PATCH|DELETE)\s/

const unquote = (token: string) => token.replace(/^["']|["')]+$/g, '')
const tokensOf = (segment: string) => (segment.trim().match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map(unquote)

// Where the command word is, past `VAR=x` prefixes and wrappers such as `sudo`; -1 when it isn't `name`.
function commandIndex(tokens: readonly string[], isName: (token: string) => boolean): number {
  const i = tokens.findIndex(t => !ASSIGNMENT.test(t) && !WRAPPERS.has(t))
  const word = tokens[i]?.split('/').pop() ?? ''

  return i >= 0 && isName(word) ? i : -1
}

function flagValue(args: readonly string[], ...names: string[]): string | undefined {
  for (const [i, arg] of args.entries()) {
    if (names.includes(arg)) return args[i + 1]
    const inline = names.find(n => arg.startsWith(`${n}=`))
    if (inline) return arg.slice(inline.length + 1)
  }

  return undefined
}

const isChanging = (method?: string) => method !== undefined && !READ_METHOD.test(method)

function isAzWrite(tokens: readonly string[], command: string): boolean {
  const at = commandIndex(tokens, word => word === 'az')
  if (at < 0) return false

  const args = tokens.slice(at + 1)
  const first = args.findIndex(a => !a.startsWith('-'))
  if (first < 0) return false

  const end = args.findIndex((a, i) => i > first && a.startsWith('-'))
  const words = args.slice(first, end < 0 ? undefined : end)
  const [group = ''] = words
  const verb = words[words.length - 1] ?? ''

  if (group === 'rest') return isChanging(flagValue(args, '--method', '-m')) && ADO_HOST.test(command)
  if (!AZ_GROUPS.has(group) || words.length < 2) return false
  if (verb === 'invoke') return isChanging(flagValue(args, '--http-method'))

  return !AZ_READS.has(verb)
}

function httpWrite(segment: string, tokens: readonly string[], command: string): ShellWrite | undefined {
  const at = commandIndex(tokens, word => HTTP_TOOL.test(word))
  if (at < 0) return undefined

  const changes =
    CHANGING_METHOD.test(segment) || BODY_FLAG.test(segment) || (HTTPIE.test(tokens[at] ?? '') && BARE_METHOD.test(`${segment} `))
  if (!changes) return undefined

  // The segment's own URL says where it goes; with the URL in a variable, the rest of the command does.
  const where = ANY_URL.test(segment) ? segment : command
  if (ADO_HOST.test(where)) return 'ado'

  return SLACK_HOST.test(where) ? 'slack' : undefined
}

export function shellWrite(command: string): ShellWrite | undefined {
  const joined = command.replace(LINE_CONTINUATION, ' ')

  for (const segment of joined.split(SEGMENTS)) {
    const tokens = tokensOf(segment)
    if (isAzWrite(tokens, joined)) return 'ado'

    const target = httpWrite(segment, tokens, joined)
    if (target) return target
  }

  return undefined
}
