#!/usr/bin/env node
// Forecasts Midas work from how long items really took. Reads the board history of the team's User Stories, Enablers
// and Bugs from ADO Analytics, works out cycle time and weekly throughput over a window, and, for an Epic, a Feature or a
// number of items, runs a Monte Carlo simulation of when they will be built. Read-only: it never writes. Prints JSON.
//
// Usage: node forecast.mjs [epicOrFeatureId] [--items N] [--share 0.5|50%] [--as-planned] [--since YYYY-MM-DD] [--today YYYY-MM-DD]
//                          [--org bigchange] [--project BigChange]
// Exit:  2 bad arguments, 3 the id isn't an Epic or Feature, 4 no az sign-in, 5 no Analytics access, 1 anything else.
// Auth:  az CLI (az account get-access-token), as the signed-in user, who needs View analytics on the project.
// Tests: node --test skills/forecast/forecast.test.mjs

import { execSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

// The team's workflow changed on this day; history from before it doesn't describe how the team works now.
export const WORKFLOW_SINCE = '2026-10-19'
// The window is the last WINDOW_WEEKS full weeks, never starting before WORKFLOW_SINCE.
export const WINDOW_WEEKS = 12
const TEAM = 'Midas'
const AREA = 'BigChange\\Finance\\Midas'
const TYPES = ['User Story', 'Enabler', 'Bug']
// The team's board columns from the first one with work in it. An item starts when it first enters Implementing,
// Reviewing, Ready for testing or Testing, and is built (reviewed and tested) when it then reaches Closing, or Done if it
// skipped Closing. An item moved from the backlog straight to Closing or Done was never worked on on the board.
export const COLUMNS = ['Implementing', 'Reviewing', 'Ready for testing', 'Testing', 'Closing', 'Done']
export const WORK_COLUMNS = COLUMNS.slice(0, 4)
const BUILT_COLUMNS = ['Closing', 'Done']
// A revision off the Midas board is placed by its state. Merge has no column: the item stays where it was. Other
// states (New, Ready, Refinement…) are before work.
const STATE_COLUMN = { Implementation: 'Implementing', Approval: 'Reviewing', Approved: 'Closing', Closed: 'Done' }
const KEEP_COLUMN_STATES = ['Merge']
const OPEN_STATES = ['Implementation', 'Approval', 'Approved', 'Merge']
// The team works across several countries, so holidays come from the team's capacity in ADO (each person's days off,
// and the team's days off), never from one country's calendar. Team days off aren't working days; main sets them.
let teamDaysOff = new Set()
export const setTeamDaysOff = days => { teamDaysOff = new Set(days) }
export const SHARES = [1, 0.5, 0.25]
const RUNS = 10000
const MAX_WEEKS = 260
// A target forecasts from its own pace once it has this many full weeks of history, with something built in at least
// MIN_OWN_BUILT_WEEKS of them; otherwise from the team's pace.
const MIN_OWN_WEEKS = 3
const MIN_OWN_BUILT_WEEKS = 2
// An epic the team pushed on, not a bucket of odd jobs: this many items built in the window, over 3 weeks or more.
const STEADY_BUILT = 10
const MIN_GROWTH_PLANNED = 8
const MIN_GROWTH_WEEKS = 4
const MIN_GROWTH_EPICS = 2

// The calendar day in the UK, where the team works, for an ISO timestamp.
export const ukDate = iso =>
  iso ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date(iso)) : null

const day = s => new Date(`${s}T12:00:00Z`)
const iso = d => d.toISOString().slice(0, 10)
export const addDays = (s, n) => { const d = day(s); d.setUTCDate(d.getUTCDate() + n); return iso(d) }

// The instant UK midnight starts a day: 23:00 UTC the day before in summer time, 00:00 UTC in winter.
export function ukMidnight(s) {
  const utc = new Date(`${s}T00:00:00Z`)
  const hourBefore = new Date(utc.getTime() - 3600e3)
  return (ukDate(hourBefore.toISOString()) === s ? hourBefore : utc).toISOString()
}

export const isWorkingDay = s => { const g = day(s).getUTCDay(); return g !== 0 && g !== 6 && !teamDaysOff.has(s) }

// Working days from a to b: the same day is 0, Monday to Tuesday is 1, Friday to Monday is 1. Team days off don't count.
export function workingDays(a, b) {
  let n = 0
  for (let s = a; s < b; s = addDays(s, 1)) if (isWorkingDay(s)) n++
  return n
}

// The Monday of a day's week.
export const weekStart = s => addDays(s, -((day(s).getUTCDay() + 6) % 7))

// Nearest-rank percentile.
export function percentile(values, p) {
  if (!values.length) return null
  const s = [...values].sort((x, y) => x - y)
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]
}

// The window always starts on a Monday: the Monday of a given --since, else WORKFLOW_SINCE, or the Monday WINDOW_WEEKS
// full weeks before this week once that is later.
export function windowStart(today, since) {
  if (since) return weekStart(since)
  const rolling = addDays(weekStart(today), -7 * WINDOW_WEEKS)
  return rolling > WORKFLOW_SINCE ? rolling : WORKFLOW_SINCE
}

const daysIn = r => { const out = []; for (let s = r.start.slice(0, 10); s <= r.end.slice(0, 10); s = addDays(s, 1)) out.push(s); return out }
const inRange = (s, r) => r.start.slice(0, 10) <= s && s <= r.end.slice(0, 10)

// The team's capacity from its ADO iterations, each { start, end, members: [{ name, perDay, daysOff: [{ start, end }] }],
// teamDaysOff: [{ start, end }] }. On each weekday, the people with capacity who aren't off. A day in no iteration with
// capacity set up is unknown, and assumes the team as it was last set up, with nobody off. null with no capacity at all.
export function capacityCalendar(iterations) {
  const set = iterations.filter(i => i.members.some(m => m.perDay > 0)).sort((a, b) => a.start.localeCompare(b.start))
  if (!set.length) return null
  const people = set.at(-1).members.filter(m => m.perDay > 0).length
  const on = s => {
    const it = set.find(i => inRange(s, i))
    if (!it) return { known: false, available: people, off: [] }
    if (it.teamDaysOff.some(r => inRange(s, r))) return { known: true, available: 0, off: ['team day off'] }
    const working = it.members.filter(m => m.perDay > 0)
    const off = working.filter(m => m.daysOff.some(r => inRange(s, r))).map(m => m.name)
    return { known: true, available: working.length - off.length, off }
  }
  return {
    people, setUpUntil: set.at(-1).end.slice(0, 10), on,
    teamDaysOff: set.flatMap(i => i.teamDaysOff.flatMap(daysIn)),
  }
}

// A week's capacity: the person-days available Monday to Friday, out of a full week for the team, and who was off.
export function weekCapacity(cal, monday) {
  const days = [0, 1, 2, 3, 4].map(k => cal.on(addDays(monday, k)))
  const off = {}
  for (const d of days) for (const name of d.off) off[name] = (off[name] ?? 0) + 1
  return {
    week: monday, personDays: days.reduce((a, d) => a + d.available, 0), full: cal.people * 5, known: days.every(d => d.known),
    off: Object.entries(off).map(([name, n]) => `${name} ${n}d`),
  }
}

// A revision's column on the Midas board. Locations on other teams' boards are ignored (a location with no team, as
// in tests, counts as the team's). Off the board, the state decides, and Merge keeps the column it came from.
export function columnOf(r, previous = null) {
  const ours = (r.BoardLocations ?? []).filter(b => b.ColumnName && (!b.Team || b.Team.TeamName === TEAM))
  const loc = ours.find(b => COLUMNS.includes(b.ColumnName)) ?? ours[0]
  if (loc) return loc.ColumnName
  if (KEEP_COLUMN_STATES.includes(r.State)) return previous
  return STATE_COLUMN[r.State] ?? null
}

// One item's flow from its revisions (any order): those current at any time since the window opened. Revisions changed
// before the window start only say where the item was when the window opened.
// started: the UK day it first entered a work column in the window. startedBefore: it was in a work column when the
// window opened. builtBefore: it was already in Closing or Done then. devDone: the day it first reached Closing or Done
// after starting (cycle time and throughput count this first build). done: its last move into Done, when it's Closed
// now. column: where it is now; builtNow: it's in Closing or Done now (a reopened item isn't). backwards: it moved back
// to an earlier column after starting. inColumn: working days in each work column from starting to built (or today).
export function itemFlow(revisions, since, today) {
  const revs = [...revisions].sort((x, y) => x.Revision - y.Revision)
  const flow = {
    started: null, startedBefore: false, builtBefore: false, devDone: null, done: null, backwards: false,
    state: revs.at(-1)?.State ?? null, column: null, builtNow: false, inColumn: {},
  }
  const rank = c => COLUMNS.indexOf(c)
  let prev = null
  let started = false
  const visits = []
  for (const r of revs) {
    const col = columnOf(r, prev)
    if (col === prev) continue
    const d = ukDate(r.ChangedDate)
    if (d < since) {
      flow.startedBefore = started = WORK_COLUMNS.includes(col)
      flow.builtBefore = BUILT_COLUMNS.includes(col)
      if (started) visits.splice(0, visits.length, { col, at: since })
    } else {
      const wasStarted = started
      if (!started && WORK_COLUMNS.includes(col)) { started = true; flow.started = d }
      if (started && !flow.devDone && BUILT_COLUMNS.includes(col)) flow.devDone = d
      if (wasStarted && rank(prev) >= 0 && rank(col) >= 0 && rank(col) < rank(prev)) flow.backwards = true
      if (started && (!flow.devDone || d === flow.devDone)) visits.push({ col, at: d })
      if (col === 'Done') flow.done = d
    }
    prev = col
  }
  visits.forEach((v, k) => {
    if (!WORK_COLUMNS.includes(v.col)) return
    const end = visits[k + 1]?.at ?? flow.devDone ?? today
    flow.inColumn[v.col] = (flow.inColumn[v.col] ?? 0) + workingDays(v.at, end)
  })
  flow.column = prev
  flow.builtNow = BUILT_COLUMNS.includes(prev) || flow.state === 'Closed'
  if (flow.state !== 'Closed') flow.done = null
  return flow
}

// The flow of an item with no revisions in the window: only where its state puts it now.
export function flowFromState(state) {
  const column = STATE_COLUMN[state] ?? null
  return { started: null, startedBefore: WORK_COLUMNS.includes(column), builtBefore: false, devDone: null, done: null,
    backwards: false, state, column, builtNow: BUILT_COLUMNS.includes(column) || state === 'Closed', inColumn: {} }
}

const stats = values => ({
  n: values.length,
  p50: percentile(values, 50), p70: percentile(values, 70), p85: percentile(values, 85), p95: percentile(values, 95),
  max: values.length ? Math.max(...values) : null,
})

// Cycle time (start → built) and lead time (start → Done), in working days, for items started in the window.
export function cycleTimes(items) {
  const out = { cycle: {}, lead: {} }
  for (const t of [...TYPES, 'All']) {
    const l = items.filter(i => i.flow.started && (t === 'All' || i.type === t))
    out.cycle[t] = stats(l.filter(i => i.flow.devDone).map(i => workingDays(i.flow.started, i.flow.devDone)))
    out.lead[t] = stats(l.filter(i => i.flow.done).map(i => workingDays(i.flow.started, i.flow.done)))
  }
  return out
}

// Where built items' time went: median and 85th percentile per work column, and each column's share of the total.
export function timeInColumns(items) {
  const built = items.filter(i => i.flow.started && i.flow.devDone)
  const total = built.reduce((a, i) => a + Object.values(i.flow.inColumn).reduce((x, y) => x + y, 0), 0)
  return {
    items: built.length,
    skippedTesting: built.filter(i => !('Testing' in i.flow.inColumn)).length,
    wentBackwards: items.filter(i => i.flow.started && i.flow.backwards).length,
    columns: WORK_COLUMNS.map(c => {
      const v = built.map(i => i.flow.inColumn[c] ?? 0)
      return { column: c, p50: percentile(v, 50), p85: percentile(v, 85), share: total ? +(v.reduce((a, b) => a + b, 0) / total).toFixed(2) : null }
    }),
  }
}

// Items built per full week (Monday to Sunday) from the window start to the last full week before today, with empty
// weeks kept as 0. Counts items started before the window too: throughput is what got built. With the team's capacity
// calendar, each week also has the person-days the team had, so a week with people off isn't taken for a slow one.
export function weeklyThroughput(items, since, today, cal = null) {
  const weeks = []
  for (let w = weekStart(since); addDays(w, 7) <= weekStart(today); w = addDays(w, 7)) {
    const c = cal ? weekCapacity(cal, w) : null
    weeks.push({ week: w, 'User Story': 0, Enabler: 0, Bug: 0, total: 0, ...(c && { personDays: c.personDays, full: c.full, off: c.off }) })
  }
  for (const i of items) {
    if (!i.flow.devDone) continue
    const w = weeks.find(x => x.week === weekStart(i.flow.devDone))
    if (w) { w[i.type]++; w.total++ }
  }
  return weeks
}

// How many weeks N items take, RUNS times over: each simulated week replays a random real week. Without capacity, the
// samples are items built per week. With capacity (the person-days of each week ahead, from week 1), the samples are
// items built per person-day, scaled by that week's person-days and rounded up or down at random by the remainder. With a
// share below 1, each built item goes to this work with that chance (the team also works on other things). With growth
// (past epics' growth factors), each run first scales the remaining items by one of them, drawn at random.
export function simulate({ samples, remaining, share = 1, capacity = null, growth = null, runs = RUNS, rng = Math.random }) {
  if (remaining <= 0) return { weeks: Array(runs).fill(0), capped: 0 }
  if (!samples.length || samples.every(s => s === 0)) return null
  const weeks = []
  let capped = 0
  for (let r = 0; r < runs; r++) {
    const target = growth?.length ? Math.round(remaining * growth[Math.floor(rng() * growth.length)]) : remaining
    let done = 0, w = 0
    while (done < target && w < MAX_WEEKS) {
      let s = samples[Math.floor(rng() * samples.length)]
      if (capacity) {
        const expected = s * (capacity[w] ?? capacity.at(-1))
        s = Math.floor(expected) + (rng() < expected % 1 ? 1 : 0)
      }
      if (share >= 1) done += s
      else for (let k = 0; k < s; k++) if (rng() < share) done++
      w++
    }
    if (done < target) capped++
    weeks.push(w)
  }
  return { weeks, capped }
}

// Percentiles of the simulated weeks as dates: week 1 is the week after today, ending on its Friday.
export function forecastDates(sim, today) {
  if (!sim) return null
  const first = addDays(weekStart(today), 7)
  const at = p => {
    const weeks = percentile(sim.weeks, p)
    return { weeks, date: weeks === 0 ? today : addDays(first, (weeks - 1) * 7 + 4) }
  }
  return { p50: at(50), p70: at(70), p85: at(85), p95: at(95), capped: sim.capped }
}

// Per week built per person-day, for weeks the team had anyone in; null without capacity.
export const perPersonDay = (counts, weeks) =>
  weeks.every(w => w.personDays != null) ? counts.map((c, k) => (weeks[k].personDays ? c / weeks[k].personDays : null)).filter(x => x != null) : null

// Started items in a work column now (not yet built, or reopened), oldest first, flagged when open longer than the
// team's 85th percentile cycle time, or since before the window.
export function aging(items, today, p85) {
  return items
    .filter(i => (i.flow.started || i.flow.startedBefore) && WORK_COLUMNS.includes(i.flow.column))
    .map(i => ({
      id: i.id, type: i.type, title: i.title, column: i.flow.column, state: i.flow.state,
      feature: i.feature ?? null, epic: i.epic?.id ?? null, started: i.flow.started, startedBefore: !!i.flow.startedBefore,
      age: i.flow.started ? workingDays(i.flow.started, today) : null, reopened: !!i.flow.devDone,
    }))
    .map(i => ({ ...i, overP85: i.startedBefore || (p85 != null && i.age > p85) }))
    .sort((x, y) => (Number(y.startedBefore) - Number(x.startedBefore)) || (y.age ?? 0) - (x.age ?? 0))
}

// Per Epic, its share of what the team built over the weeks it was being built (first to last build, gaps included).
export function epicShares(items, weeks) {
  const by = new Map()
  for (const i of items) {
    if (!i.epic || !i.flow.devDone) continue
    const w = weekStart(i.flow.devDone)
    if (!weeks.some(x => x.week === w)) continue
    const e = by.get(i.epic.id) ?? { id: i.epic.id, title: i.epic.title, built: 0, weeks: new Set() }
    e.built++
    e.weeks.add(w)
    by.set(i.epic.id, e)
  }
  return [...by.values()].map(e => {
    const ws = [...e.weeks].sort()
    const span = weeks.filter(x => x.week >= ws[0] && x.week <= ws.at(-1))
    const team = span.reduce((a, x) => a + x.total, 0)
    return { id: e.id, title: e.title, built: e.built, weeks: span.length, perWeek: +(e.built / span.length).toFixed(1), share: team ? +(e.built / team).toFixed(2) : null }
  }).sort((x, y) => y.built - x.built)
}

// The target's own items built per full week, from the week its first item started (or the window start, for work
// already in progress then).
export function ownSamples(targetItems, weeks) {
  if (!weeks.length) return null
  const starts = targetItems.map(i => (i.flow.startedBefore ? weeks[0].week : i.flow.started)).filter(Boolean).sort()
  if (!starts.length) return null
  const span = weeks.filter(w => w.week >= weekStart(starts[0]))
  return span.map(w => targetItems.filter(i => i.flow.devDone && weekStart(i.flow.devDone) === w.week).length)
}

// The shares to forecast new work at: what epics the team pushed on (10 or more items built over 3 weeks or more; not
// buckets of odd jobs) really got, the most and the typical
// one, and half the team, for when it gets the team's focus. The fixed SHARES when no epic has that history yet.
export function sharesFrom(epics) {
  const steady = epics.filter(e => e.weeks >= 3 && e.built >= STEADY_BUILT && e.share > 0).map(e => e.share)
  if (!steady.length) return SHARES
  return [...new Set([0.5, Math.max(...steady), percentile(steady, 50)])].sort((x, y) => y - x)
}

// How much epics grew once work on them began, inside the window: what each still had to build when its work began (or
// when the window opened, if it began before), against what that became: those items not removed, plus every item
// added after. Only epics the team pushed on (built: STEADY_BUILT items built in the window), with a real plan then
// (MIN_GROWTH_PLANNED items) and MIN_GROWTH_WEEKS weeks since. Epics still in progress may grow more. Each item:
// created, closed (dates or null), removedOn (date or null), flow or null.
export function epicGrowth(epics, since, today) {
  const out = []
  for (const e of epics) {
    if ((e.built ?? 0) < STEADY_BUILT) continue
    const its = e.items
    const before = its.some(i => (i.closed && i.closed < since) || i.flow?.startedBefore || i.flow?.builtBefore)
    const from = before ? since : its.map(i => i.flow?.started).filter(Boolean).sort()[0]
    if (!from || addDays(from, 7 * MIN_GROWTH_WEEKS) > today) continue
    const builtBy = i => (i.closed && i.closed < from) || (from === since && i.flow?.builtBefore) || (i.flow?.devDone && i.flow.devDone < from)
    const planned = its.filter(i => i.created <= from && !(i.removedOn && i.removedOn <= from) && !builtBy(i))
    if (planned.length < MIN_GROWTH_PLANNED) continue
    const kept = planned.filter(i => !i.removedOn).length
    const added = its.filter(i => i.created > from && !i.removedOn).length
    out.push({ id: e.id, title: e.title, from, planned: planned.length, removed: planned.length - kept, added,
      became: kept + added, factor: Math.round(((kept + added) / planned.length) * 100) / 100 })
  }
  return out.sort((a, b) => b.planned - a.planned)
}

// The forecast: from the target's own pace when it has enough history, otherwise from the team's at each share. own and
// team are { counts, rates }: items built per week, and per person-day (null without capacity). ahead is the team's
// person-days for each week from week 1; with it and rates, each week ahead is scaled by who is in. dates is null when
// there is nothing to replay.
export function forecastFor({ remaining, own = null, team, share = null, shares = SHARES, ahead = null, growth = null, today, rng }) {
  if (remaining <= 0) return { basis: null, reason: 'nothing left to build', remaining }
  const run = (pace, s = 1) => {
    const byCapacity = !!(ahead && pace.rates?.length)
    return forecastDates(simulate({ samples: byCapacity ? pace.rates : pace.counts, capacity: byCapacity ? ahead : null, growth, remaining, share: s, rng }), today)
  }
  const counts = own?.counts ?? null
  const builtWeeks = counts ? counts.filter(x => x > 0).length : 0
  if (counts && counts.length >= MIN_OWN_WEEKS && builtWeeks >= MIN_OWN_BUILT_WEEKS)
    return { basis: 'own', byCapacity: !!(ahead && own.rates?.length), remaining, samples: counts, dates: run(own) }
  const reason = !counts ? 'no work on it yet'
    : counts.length < MIN_OWN_WEEKS ? `only ${counts.length} full week${counts.length === 1 ? '' : 's'} of its own history`
    : builtWeeks === 0 ? `worked on for ${counts.length} weeks with nothing built yet`
    : `something built in only ${builtWeeks} of ${counts.length} weeks`
  return {
    basis: 'team', byCapacity: !!(ahead && team.rates?.length), reason, remaining, samples: team.counts, ownSamples: counts,
    byShare: (share ? [share] : shares).map(s => ({ share: s, dates: run(team, s) })),
  }
}

// What a target has: its own team's items built and still to build, by feature, and other teams' items apart.
// Each kid: { id, title, type, state, area, feature, featureTitle, created, flow }.
export function targetCounts(kids) {
  const ours = kids.filter(k => !k.area || k.area.startsWith(AREA))
  const left = ours.filter(k => !k.flow.builtNow)
  const inWork = k => WORK_COLUMNS.includes(k.flow.column)
  const byFeature = new Map()
  for (const k of left) {
    const f = byFeature.get(k.feature) ?? { feature: k.feature, title: k.featureTitle ?? null, remaining: 0, inProgress: 0, notStarted: 0, oldestCreated: null }
    f.remaining++
    if (inWork(k)) f.inProgress++
    else f.notStarted++
    const created = k.created ? ukDate(k.created) : null
    if (created && (!f.oldestCreated || created < f.oldestCreated)) f.oldestCreated = created
    byFeature.set(k.feature, f)
  }
  return {
    items: ours.length, built: ours.length - left.length, remaining: left.length,
    inProgress: left.filter(inWork).length, notStarted: left.filter(k => !inWork(k)).length,
    byFeature: [...byFeature.values()].sort((x, y) => y.remaining - x.remaining),
    remainingItems: left.map(k => ({ id: k.id, title: k.title, type: k.type, state: k.state, column: k.flow.column, feature: k.feature, created: k.created ? ukDate(k.created) : null })),
    otherTeams: kids.filter(k => !ours.includes(k)).map(k => ({ id: k.id, title: k.title, area: k.area, state: k.state })),
  }
}

// Arguments: an optional Epic or Feature id (digits or #digits), or --items N, plus flags. Throws on anything unclear.
export function parseArgs(args, today) {
  const VALUE_FLAGS = ['items', 'share', 'since', 'today', 'org', 'project']
  const o = { targetId: null, items: null, share: null, since: null, today, org: 'bigchange', project: 'BigChange', asPlanned: false }
  const date = (name, v) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(v ?? '')) throw new Error(`--${name} needs a date as YYYY-MM-DD`); return v }
  for (let k = 0; k < args.length; k++) {
    const a = args[k]
    if (a.startsWith('--')) {
      const name = a.slice(2)
      if (name === 'as-planned') { o.asPlanned = true; continue }
      if (!VALUE_FLAGS.includes(name)) throw new Error(`Unknown option ${a}`)
      const v = args[++k]
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value`)
      if (name === 'items') { if (!/^\d+$/.test(v) || +v === 0) throw new Error('--items needs a whole number above 0'); o.items = +v }
      else if (name === 'share') {
        const pct = /^(\d+(?:\.\d+)?)%$/.exec(v)
        const s = pct ? +pct[1] / 100 : /^\d*\.?\d+$/.test(v) ? +v : NaN
        if (!(s > 0 && s <= 1)) throw new Error('--share needs a part of the team above 0 and up to 1, as 0.5 or 50%')
        o.share = s
      } else if (name === 'since' || name === 'today') o[name] = date(name, v)
      else o[name] = v
    } else if (/^#?\d+$/.test(a)) {
      if (o.targetId) throw new Error('Give one Epic or Feature id')
      o.targetId = Number(a.replace('#', ''))
    } else throw new Error(`Not understood: ${a}`)
  }
  if (o.targetId && o.items) throw new Error('Give an Epic or Feature id, or --items, not both')
  return o
}

async function main() {
  let o
  try { o = parseArgs(process.argv.slice(2), ukDate(new Date().toISOString())) } catch (e) {
    console.error(`${e.message}\nUsage: node forecast.mjs [epicOrFeatureId] [--items N] [--share 0.5|50%] [--as-planned] [--since YYYY-MM-DD] [--today YYYY-MM-DD]`)
    process.exit(2)
  }
  const { today } = o
  const since = windowStart(today, o.since)

  let token
  try {
    token = execSync('az account get-access-token --resource 499b84ac-1321-427f-aa17-267ca6975798 --query accessToken -o tsv',
      { encoding: 'utf8', shell: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch {
    console.error('Could not get an Azure DevOps token from az. Run `az login` and try again.')
    process.exit(4)
  }
  const base = `https://analytics.dev.azure.com/${o.org}/${o.project}/_odata/v4.0-preview`
  const odata = async (entity, params) => {
    const out = []
    const u = new URL(`${base}/${entity}`)
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
    for (let next = u.toString(); next;) {
      const res = await fetch(next, { headers: { Authorization: `Bearer ${token}` } })
      if (res.status === 401 || res.status === 403) {
        console.error(`No access to ADO Analytics (${res.status}): you need View analytics on the ${o.project} project.`)
        process.exit(5)
      }
      if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${entity}\n${(await res.text()).slice(0, 2000)}`)
      const j = await res.json()
      out.push(...j.value)
      next = j['@odata.nextLink']
    }
    return out
  }
  const chunks = (ids, n = 100) => Array.from({ length: Math.ceil(ids.length / n) }, (_, k) => ids.slice(k * n, k * n + n))
  const list = values => values.map(v => (typeof v === 'string' ? `'${v.replace(/'/g, "''")}'` : v)).join(',')
  const typeFilter = `WorkItemType in (${list(TYPES)})`
  const areaPath = `'${AREA.replace(/'/g, "''")}'`
  const from = ukMidnight(since)

  // The team's capacity per iteration: who works, their days off and the team's days off. Without it, the forecast
  // still runs, from items built per week.
  let cal = null
  let capacityError = null
  try {
    const team = `https://dev.azure.com/${o.org}/${o.project}/${TEAM}/_apis/work/teamsettings/iterations`
    const rest = async u => {
      const res = await fetch(`${u}${u.includes('?') ? '&' : '?'}api-version=7.1`, { headers: { Authorization: `Bearer ${token}` } })
      if (!res.ok) throw new Error(`${res.status} ${res.statusText} reading the ${TEAM} team's capacity`)
      return res.json()
    }
    const iterations = []
    for (const it of (await rest(team)).value) {
      const { startDate, finishDate } = it.attributes ?? {}
      if (!startDate || !finishDate || finishDate.slice(0, 10) < since) continue
      const cap = await rest(`${team}/${it.id}/capacities`)
      const off = await rest(`${team}/${it.id}/teamdaysoff`)
      iterations.push({
        start: startDate, end: finishDate, teamDaysOff: off.daysOff ?? [],
        members: (cap.teamMembers ?? cap.value ?? []).map(m => ({
          name: m.teamMember.displayName.split(' ')[0],
          perDay: m.activities.reduce((a, x) => a + (x.capacityPerDay ?? 0), 0),
          daysOff: m.daysOff ?? [],
        })),
      })
    }
    cal = capacityCalendar(iterations)
    if (!cal) capacityError = `no capacity is set up for the ${TEAM} team in ADO`
  } catch (e) { capacityError = e.message }
  if (cal) setTeamDaysOff(cal.teamDaysOff)

  // Every revision current at any time since the window opened, of items in the team's area now (so an item moved into
  // it keeps its earlier history). Items untouched since then come only when they're still being worked on.
  const revisions = await odata('WorkItemRevisions', {
    $select: 'WorkItemId,Revision,State,ChangedDate',
    $filter: `RevisedDate ge ${from} and startswith(WorkItem/Area/AreaPath,${areaPath}) and WorkItem/${typeFilter}`
      + ` and (ChangedDate ge ${from} or IsCurrent eq false or State in (${list(OPEN_STATES)}))`,
    $expand: 'BoardLocations($select=ColumnName;$expand=Team($select=TeamName))',
  })
  const ids = [...new Set(revisions.map(r => r.WorkItemId))]
  const current = []
  for (const c of chunks(ids, 200))
    current.push(...await odata('WorkItems', { $select: 'WorkItemId,WorkItemType,Title,State,ParentWorkItemId', $filter: `WorkItemId in (${list(c)})` }))
  const removedOn = new Map()
  for (const r of revisions) if (r.State === 'Removed' && !removedOn.has(r.WorkItemId)) removedOn.set(r.WorkItemId, ukDate(r.ChangedDate))
  const revsBy = new Map()
  for (const r of revisions) revsBy.set(r.WorkItemId, [...(revsBy.get(r.WorkItemId) ?? []), r])

  // Feature → Epic, for each item's parent.
  const getItems = async (wanted, select = 'WorkItemId,WorkItemType,Title,ParentWorkItemId') => {
    const out = new Map()
    for (const c of chunks([...new Set(wanted)].filter(Boolean)))
      for (const p of await odata('WorkItems', { $select: select, $filter: `WorkItemId in (${list(c)})` })) out.set(p.WorkItemId, p)
    return out
  }
  const parents = await getItems(current.map(c => c.ParentWorkItemId))
  const epics = await getItems([...parents.values()].filter(p => p.WorkItemType === 'Feature').map(p => p.ParentWorkItemId))

  const all = current
    .filter(c => c.State !== 'Removed')
    .map(c => {
      const feature = parents.get(c.ParentWorkItemId)
      const epic = feature?.WorkItemType === 'Feature' ? epics.get(feature.ParentWorkItemId) : null
      return {
        id: c.WorkItemId, type: c.WorkItemType, title: c.Title,
        feature: feature?.WorkItemType === 'Feature' ? feature.WorkItemId : null,
        epic: epic?.WorkItemType === 'Epic' ? { id: epic.WorkItemId, title: epic.Title } : null,
        flow: itemFlow(revsBy.get(c.WorkItemId), since, today),
      }
    })

  const times = cycleTimes(all)
  const weeks = weeklyThroughput(all, since, today, cal)
  const result = {
    window: { since, until: addDays(weekStart(today), -1), fullWeeks: weeks.length, today, workflowSince: WORKFLOW_SINCE },
    capacity: null,
    startedInWindow: all.filter(i => i.flow.started).length,
    cycleTime: times.cycle,
    leadTime: times.lead,
    throughput: weeks,
    timeInColumns: timeInColumns(all),
    aging: aging(all, today, times.cycle.All.p85),
    epicShares: epicShares(all, weeks),
    growth: null,
    target: null,
    forecast: null,
  }
  const counts = weeks.map(w => w.total)
  const teamPace = { counts, rates: perPersonDay(counts, weeks) }
  const firstWeek = addDays(weekStart(today), 7)
  const ahead = cal ? Array.from({ length: MAX_WEEKS }, (_, k) => weekCapacity(cal, addDays(firstWeek, 7 * k))) : null
  const aheadDays = ahead?.map(w => w.personDays) ?? null
  const shares = sharesFrom(result.epicShares)

  // How the epics worked on in the window grew: all their children, including backlog items nobody touched.
  const worked = [...new Map(all.filter(i => i.epic).map(i => [i.epic.id, i.epic])).values()]
  const epicFeatures = []
  for (const c of chunks(worked.map(e => e.id)))
    epicFeatures.push(...await odata('WorkItems', { $select: 'WorkItemId,ParentWorkItemId', $filter: `ParentWorkItemId in (${list(c)}) and WorkItemType eq 'Feature'` }))
  const epicOf = new Map([...worked.map(e => [e.id, e.id]), ...epicFeatures.map(f => [f.WorkItemId, f.ParentWorkItemId])])
  const epicKids = []
  for (const c of chunks([...epicOf.keys()]))
    epicKids.push(...await odata('WorkItems', {
      $select: 'WorkItemId,State,CreatedDate,ClosedDate,StateChangeDate,ParentWorkItemId',
      $filter: `ParentWorkItemId in (${list(c)}) and ${typeFilter}`,
    }))
  const flowOf = new Map(all.map(i => [i.id, i.flow]))
  const growthEpics = epicGrowth(worked.map(e => ({
    id: e.id, title: e.title, built: result.epicShares.find(x => x.id === e.id)?.built ?? 0,
    items: epicKids.filter(k => epicOf.get(k.ParentWorkItemId) === e.id).map(k => ({
      created: ukDate(k.CreatedDate), closed: k.State === 'Closed' ? ukDate(k.ClosedDate) : null,
      removedOn: k.State === 'Removed' ? (removedOn.get(k.WorkItemId) ?? ukDate(k.StateChangeDate)) : null,
      flow: flowOf.get(k.WorkItemId) ?? null,
    })),
  })), since, today)
  const factors = growthEpics.map(g => g.factor)
  result.growth = { epics: growthEpics, applied: false, reason: null, items: null }
  const growthFor = (nothingStarted, remaining) => {
    result.growth.reason = o.asPlanned ? 'asked for as planned'
      : !nothingStarted ? 'it has work already, so its remaining items are what it is now'
      : factors.length < MIN_GROWTH_EPICS ? `only ${factors.length} epic${factors.length === 1 ? '' : 's'} the team pushed on with a plan of ${MIN_GROWTH_PLANNED} or more items and ${MIN_GROWTH_WEEKS} weeks of history`
      : null
    result.growth.applied = !result.growth.reason
    // What the planned items likely become: grown by the least and the most any epic grew.
    if (result.growth.applied) result.growth.items = { planned: remaining, low: Math.round(remaining * Math.min(...factors)), high: Math.round(remaining * Math.max(...factors)) }
    return result.growth.applied ? factors : null
  }

  if (o.targetId) {
    const [t] = await odata('WorkItems', { $select: 'WorkItemId,WorkItemType,Title,State', $filter: `WorkItemId eq ${o.targetId}` })
    if (!t || !['Epic', 'Feature'].includes(t.WorkItemType)) {
      console.error(t ? `${o.targetId} is a ${t.WorkItemType}; give an Epic or a Feature, or --items N` : `${o.targetId} not found`)
      process.exit(3)
    }
    const childSelect = 'WorkItemId,WorkItemType,Title,State,ParentWorkItemId,CreatedDate'
    let features = [{ WorkItemId: t.WorkItemId, Title: t.Title }]
    let parentIds = [t.WorkItemId]
    if (t.WorkItemType === 'Epic') {
      features = await odata('WorkItems', { $select: 'WorkItemId,Title', $filter: `ParentWorkItemId eq ${t.WorkItemId} and WorkItemType eq 'Feature' and State ne 'Removed'` })
      parentIds = [t.WorkItemId, ...features.map(f => f.WorkItemId)]
    }
    const children = []
    for (const c of chunks(parentIds))
      children.push(...await odata('WorkItems', {
        $select: childSelect, $expand: 'Area($select=AreaPath)',
        $filter: `ParentWorkItemId in (${list(c)}) and WorkItemType in (${list([...TYPES, 'Spike'])}) and State ne 'Removed'`,
      }))
    const featureTitle = new Map(features.map(f => [f.WorkItemId, f.Title]))
    const flows = new Map(all.map(i => [i.id, i]))
    const kids = children.filter(c => TYPES.includes(c.WorkItemType)).map(c => {
      const known = flows.get(c.WorkItemId)
      return {
        id: c.WorkItemId, title: c.Title, type: c.WorkItemType, state: c.State, area: c.Area?.AreaPath ?? null,
        feature: c.ParentWorkItemId === t.WorkItemId && t.WorkItemType === 'Epic' ? null : c.ParentWorkItemId,
        featureTitle: featureTitle.get(c.ParentWorkItemId) ?? null, created: c.CreatedDate,
        flow: known?.flow ?? flowFromState(c.State),
      }
    })
    const tc = targetCounts(kids)
    result.target = {
      id: t.WorkItemId, type: t.WorkItemType, title: t.Title, state: t.State,
      features: t.WorkItemType === 'Epic' ? features.length : null,
      spikesOpen: children.filter(c => c.WorkItemType === 'Spike' && c.State !== 'Closed').length,
      ...tc,
    }
    const ownCounts = ownSamples(kids.filter(k => !tc.otherTeams.some(x => x.id === k.id)), weeks)
    const own = ownCounts && { counts: ownCounts, rates: perPersonDay(ownCounts, weeks.slice(weeks.length - ownCounts.length)) }
    const growth = growthFor(tc.built === 0 && tc.inProgress === 0, tc.remaining)
    result.forecast = forecastFor({ remaining: tc.remaining, own, team: teamPace, share: o.share, shares, ahead: aheadDays, growth, today })
  } else if (o.items) {
    result.target = { items: o.items }
    result.forecast = forecastFor({ remaining: o.items, team: teamPace, share: o.share, shares, ahead: aheadDays, growth: growthFor(true, o.items), today })
  }

  // The weeks ahead, up to the latest 95% date, where fewer people are in than the full team (after setUpUntil, ADO has
  // no capacity, and the forecast assumes the whole team with nobody off).
  const dates = [result.forecast?.dates, ...(result.forecast?.byShare ?? []).map(s => s.dates)].filter(Boolean)
  const horizon = dates.map(d => d.p95.date).sort().at(-1) ?? addDays(firstWeek, 7 * 12)
  result.capacity = cal
    ? {
      people: cal.people, fullWeek: cal.people * 5, setUpUntil: cal.setUpUntil, teamDaysOff: cal.teamDaysOff.filter(d => d >= since),
      historyWeeksShort: weeks.filter(w => w.personDays < w.full).length,
      ahead: ahead.filter(w => w.week <= horizon && w.personDays < w.full)
        .map(w => ({ week: w.week, personDays: w.personDays, full: w.full, known: w.known, off: w.off })),
    }
    : { error: capacityError }
  console.log(JSON.stringify(result, null, 2))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(e => { console.error(e.message ?? e); process.exit(1) })
}
