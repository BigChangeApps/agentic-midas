import { atom, read, update } from 'claude-code'
import type { EngineInterface, On } from 'claude-code'

import { EDIT_TOOLS, destructiveOp, isText, pathOf } from './feature'

// The task a /develop or /deliver run keeps under .midas/tasks/<type>/<task>/.
const STATE_FILE = /\/\.midas\/tasks\/[^/]+\/[^/]+\/orchestrator-state\.yml$/
const OPEN = ['pending', 'in_progress', 'blocked']

const task = atom({ plugin: 'agentic-midas', key: 'task' } as const, null)

export const isStateFile = (path: string) => STATE_FILE.test(path)

// The workflow engine writes a run's state through the shell: the absolute `--state=` path of a call of its script.
const ENGINE_CALL = /\/skills\/workflow-engine\/scripts\/workflow\.mjs'?\s/
const STATE_FLAG = /--state=(?:'([^']+)'|(\S+))/

export function engineStateOf(command: string): string | undefined {
  if (!ENGINE_CALL.test(command)) return undefined
  const match = STATE_FLAG.exec(command)
  const path = match?.[1] ?? match?.[2]
  return path && path.startsWith('/') && isStateFile(path) ? path : undefined
}

// `task.status` from orchestrator-state.yml: the first `status:` nested under the top-level `task:` key.
export function taskStatusOf(yaml: string): string | undefined {
  const block = /^task:[ \t]*\n((?:[ \t]+.*\n?|[ \t]*\n)*)/m.exec(yaml)?.[1] ?? ''
  return /^[ \t]+status:[ \t]*([\w-]+)/m.exec(block)?.[1]
}

export const isOpen = (status?: string) => status !== undefined && OPEN.includes(status)

const DELIVERY = /\/\.midas\/tasks\/delivery\//
const GATE_RULE =
  'Every MANDATORY GATE still uses AskUserQuestion, whatever the permission mode. The only questions answered without asking are those a delivery mandate recorded in a delivery state file (delivery_context.mandate.may) covers, read from the file, never from memory, and those of a run its state marks task.supervisor_mode (--allow), which the gate-supervisor agent decides on the record.'

export const isDelivery = (path: string): boolean => DELIVERY.test(path)

// A delivery runs its builder inside it, so the builder's state file doesn't take the reminder from an open delivery.
export function nextTask(current: string | null, written: string): string {
  return current && isDelivery(current) && !isDelivery(written) ? current : written
}

export function taskReminderText(statePath: string): string {
  const resume = isDelivery(statePath)
    ? 'Before going on, read that file. If its status is blocked with a waiting_for, the delivery is waiting for people or a pipeline: leave it until the user asks to carry on. Otherwise invoke /agentic-midas:deliver with the task folder: it works out the stage from the work item, git and the pull requests, and treats the state file as a cache.'
    : 'Before going on, run the workflow engine\'s resume-check --state=<that file>: it names the step to brief next. If the workflow engine skill is no longer in your context, invoke /agentic-midas:develop again with the task folder; the engine resumes the run from its saved progress.'

  return [`A Midas orchestrator workflow is in progress; its state is ${statePath}.`, resume, GATE_RULE].join('\n')
}

// Subagents never throw away work: git commands that discard changes are refused, `rm -r` is put to the user.
export function subagentVerdict(command: string): { decision: 'deny' | 'ask'; reason: string } | undefined {
  const destructive = destructiveOp(command, '')
  if (!destructive) return undefined

  return destructive.isAsked
    ? { decision: 'ask', reason: `A subagent wants to run ${destructive.op}.` }
    : { decision: 'deny', reason: `Subagents may not run ${destructive.op}: it can throw away uncommitted work. Report back instead.` }
}

export function registerDevelop(on: On) {
  on('tool.check', { tool: 'Bash' }, async ($, e, next) => {
    const command = (e.input as { command?: unknown } | undefined)?.command
    const verdict = e.agentId && isText(command) ? subagentVerdict(command) : undefined

    return verdict ?? next(e)
  })

  // The engine's freeze writes a run's state first, so its call tells which task is running.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const ran = await next(e)
    const path = !e.agentId && isText(e.command) ? engineStateOf(e.command) : undefined
    if (path && ran.deny === undefined && !ran.isError) await update($, task, current => nextTask(current, path))

    return ran
  })

  // /deliver writes its own state file with the edit tools.
  on('tool.call', { tool: EDIT_TOOLS }, async ($, e, next) => {
    const ran = await next(e)
    const path = pathOf(e)
    if (ran.deny === undefined && !ran.isError && isStateFile(path)) await update($, task, current => nextTask(current, path))

    return ran
  })

}

// The system prompt section that keeps a running task in view after compaction; none once its status is closed.
export async function taskSection($: EngineInterface) {
  const statePath = await read($, task)
  if (!statePath) return []

  const status = taskStatusOf(await $.fs.read(statePath).catch(() => ''))
  if (!isOpen(status)) {
    await update($, task, () => null)
    return []
  }

  return [{ id: 'agentic-midas:task', text: taskReminderText(statePath), scope: 'session' as const }]
}
