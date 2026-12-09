// node --test skills/forecast/forecast.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SHARES, WORKFLOW_SINCE, aging, capacityCalendar, epicGrowth, sharesFrom, columnOf, cycleTimes, epicShares, flowFromState, forecastDates,
  forecastFor, itemFlow, ownSamples, parseArgs, percentile, perPersonDay, setTeamDaysOff, simulate, targetCounts,
  timeInColumns, ukDate, ukMidnight, weekCapacity, weekStart, weeklyThroughput, windowStart, workingDays,
} from './forecast.mjs'

const SINCE = '2026-10-19'
let seq = 0
// A revision: day, Midas board column (null: off the board), state, time of day in UTC.
const r = (at, col, state = 'Approval', time = 'T10:00:00Z') =>
  ({ Revision: ++seq, ChangedDate: `${at}${time}`, State: state, BoardLocations: col ? [{ ColumnName: col, Team: { TeamName: 'Midas' } }] : [] })
const item = (type, flow, extra = {}) => ({ id: ++seq, type, title: 't', ...extra, flow: { inColumn: {}, ...flow } })
const rngOf = vals => { let k = 0; return () => vals[k++ % vals.length] }

test('UK day: a late evening change in summer time is the next day in the UK', () => {
  assert.equal(ukDate('2026-10-18T23:30:00Z'), '2026-10-19')
  assert.equal(ukDate('2026-11-08T23:30:00Z'), '2026-11-08')
  assert.equal(ukMidnight('2026-10-19'), '2026-10-18T23:00:00.000Z') // summer time
  assert.equal(ukMidnight('2026-11-02'), '2026-11-02T00:00:00.000Z')
  assert.equal(weekStart(ukDate('2027-04-04T23:30:00Z')), '2027-04-05') // Sunday night UTC is Monday in the UK
})

test("working days skip weekends and the team's days off; the same day is 0", () => {
  assert.equal(workingDays('2026-11-02', '2026-11-02'), 0)
  assert.equal(workingDays('2026-11-02', '2026-11-03'), 1)
  assert.equal(workingDays('2026-11-06', '2026-11-09'), 1) // Friday to Monday
  assert.equal(workingDays('2026-12-24', '2026-12-29'), 3) // no country's holidays are assumed
  setTeamDaysOff(['2026-12-25', '2026-12-28'])
  assert.equal(workingDays('2026-12-24', '2026-12-29'), 1)
  setTeamDaysOff([])
  assert.equal(weekStart('2026-11-08'), '2026-11-02') // a Sunday belongs to the week before
})

// Two iterations with capacity set up, the second one with a team day off and people off; nothing after 31 Dec.
const CAL = capacityCalendar([
  { start: '2026-10-14T00:00:00Z', end: '2026-10-27T00:00:00Z', teamDaysOff: [],
    members: [{ name: 'Ana', perDay: 6, daysOff: [{ start: '2026-10-19T00:00:00Z', end: '2026-10-23T00:00:00Z' }] }, { name: 'Bo', perDay: 6, daysOff: [] }, { name: 'PM', perDay: 0, daysOff: [] }] },
  { start: '2026-10-28T00:00:00Z', end: '2026-12-31T00:00:00Z', teamDaysOff: [{ start: '2026-12-25T00:00:00Z', end: '2026-12-25T00:00:00Z' }],
    members: [{ name: 'Ana', perDay: 6, daysOff: [{ start: '2026-12-28T00:00:00Z', end: '2026-12-31T00:00:00Z' }] }, { name: 'Bo', perDay: 6, daysOff: [] }, { name: 'Cy', perDay: 3, daysOff: [] }] },
  { start: '2027-01-01T00:00:00Z', end: '2027-03-31T00:00:00Z', teamDaysOff: [], members: [{ name: 'PM', perDay: 0, daysOff: [] }] },
])

test("the team's capacity: who is in each weekday, from each person's and the team's days off in ADO", () => {
  assert.deepEqual([CAL.people, CAL.setUpUntil, CAL.teamDaysOff], [3, '2026-12-31', ['2026-12-25']])
  assert.deepEqual(weekCapacity(CAL, '2026-10-19'), { week: '2026-10-19', personDays: 5, full: 15, known: true, off: ['Ana 5d'] })
  assert.deepEqual(weekCapacity(CAL, '2026-12-21'), { week: '2026-12-21', personDays: 12, full: 15, known: true, off: ['team day off 1d'] })
  assert.deepEqual(weekCapacity(CAL, '2026-12-28').personDays, 11) // Ana off 4 days, then 1 Jan has no capacity set up
  assert.deepEqual(weekCapacity(CAL, '2027-01-04'), { week: '2027-01-04', personDays: 15, full: 15, known: false, off: [] })
  assert.equal(capacityCalendar([{ start: '2027-01-01', end: '2027-03-31', teamDaysOff: [], members: [] }]), null)
})

test('throughput per person-day leaves out weeks nobody was in', () => {
  const weeks = weeklyThroughput([], SINCE, '2026-11-02', CAL)
  assert.deepEqual(weeks.map(w => [w.personDays, w.full]), [[5, 15], [13, 15]]) // 26-27 Oct: Ana and Bo, then all three
  assert.deepEqual(perPersonDay([5, 13], weeks), [1, 1])
  assert.deepEqual(perPersonDay([3, 6], [{ personDays: 0 }, { personDays: 12 }]), [0.5])
  assert.equal(perPersonDay([3], [{}]), null)
})

test('nearest-rank percentiles', () => {
  assert.equal(percentile([5, 1, 3, 2, 4], 50), 3)
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 85), 9)
  assert.equal(percentile([], 50), null)
})

test('the window starts at the workflow change until there are 12 full weeks, then rolls, always on a Monday', () => {
  assert.equal(windowStart('2026-12-09'), WORKFLOW_SINCE)
  for (const [today, start] of [['2027-01-17', '2026-10-19'], ['2027-01-18', '2026-10-26']]) {
    assert.equal(windowStart(today), start)
    assert.equal(weeklyThroughput([], start, today).length, 12)
  }
  assert.equal(windowStart('2026-12-09', '2026-11-04'), '2026-11-02') // a mid-week --since starts on its Monday
})

test("a revision is placed by its Midas board column, or by its state off the board; Merge keeps the column", () => {
  const rev = (State, BoardLocations) => ({ State, BoardLocations })
  assert.equal(columnOf(rev('New', [{ ColumnName: 'Done', Team: { TeamName: 'Dev Team' } }, { ColumnName: 'Testing', Team: { TeamName: 'Midas' } }])), 'Testing')
  assert.equal(columnOf(rev('Approval', [{ ColumnName: null }])), 'Reviewing')
  assert.equal(columnOf(rev('Closed')), 'Done')
  assert.equal(columnOf(rev('New', [])), null)
  assert.equal(columnOf(rev('Merge', []), 'Testing'), 'Testing')
})

test('an item starts in a work column, is built at Closing, and its time is booked per column', () => {
  const f = itemFlow([
    r('2026-11-02', 'Backlog', 'New'), r('2026-11-03', 'Implementing', 'Implementation'), r('2026-11-04', 'Reviewing'),
    r('2026-11-05', 'Testing'), r('2026-11-06', 'Closing'), r('2026-11-09', 'Done', 'Closed'),
  ], SINCE, '2026-12-09')
  assert.deepEqual([f.started, f.devDone, f.done, f.column, f.builtNow, f.backwards], ['2026-11-03', '2026-11-06', '2026-11-09', 'Done', true, false])
  assert.deepEqual(f.inColumn, { Implementing: 1, Reviewing: 1, Testing: 1 })
})

test('an item moved from the backlog straight to Closing or Done was never worked on; later work starts it', () => {
  const done = itemFlow([r('2026-11-02', 'Backlog', 'New'), r('2026-11-03', 'Done', 'Closed')], SINCE, '2026-12-09')
  assert.deepEqual([done.started, done.devDone, done.builtNow], [null, null, true])
  const closing = itemFlow([r('2026-11-02', 'Backlog', 'New'), r('2026-11-02', 'Closing'), r('2026-11-02', 'Implementing', 'Implementation'), r('2026-11-05', 'Closing')], SINCE, '2026-12-09')
  assert.deepEqual([closing.started, closing.devDone, closing.backwards], ['2026-11-02', '2026-11-05', false])
})

test('where an item was when the window opened: in progress, or already built', () => {
  const wip = itemFlow([r('2026-10-10', 'Implementing', 'Implementation'), r('2026-10-21', 'Closing')], SINCE, '2026-12-09')
  assert.deepEqual([wip.startedBefore, wip.started, wip.devDone, wip.inColumn.Implementing], [true, null, '2026-10-21', 2])
  const waiting = itemFlow([r('2026-10-10', 'Closing')], SINCE, '2026-12-09')
  assert.deepEqual([waiting.builtBefore, waiting.devDone, waiting.builtNow], [true, null, true])
  // late on the evening before, UK time, is still before the window
  const evening = itemFlow([r('2026-10-18', 'Implementing', 'Implementation', 'T22:30:00Z')], SINCE, '2026-12-09')
  assert.equal(evening.startedBefore, true) // 22:30 UTC on 18 Oct is 23:30 UK time on the 18th
  const pastMidnight = itemFlow([r('2026-10-18', 'Implementing', 'Implementation', 'T23:30:00Z')], SINCE, '2026-12-09')
  assert.equal(pastMidnight.started, '2026-10-19')
})

test('an item reopened after Closing keeps its first build but is no longer built now', () => {
  const f = itemFlow([r('2026-11-02', 'Implementing', 'Implementation'), r('2026-11-04', 'Closing', 'Approved'), r('2026-11-09', 'Implementing', 'Implementation')], SINCE, '2026-11-11')
  assert.deepEqual([f.devDone, f.builtNow, f.column, f.backwards], ['2026-11-04', false, 'Implementing', true])
  assert.equal(aging([{ id: 1, type: 'Bug', title: 't', flow: f }], '2026-11-11', 10)[0].reopened, true)
})

test('Merge off the board neither moves an item backwards nor books time to Reviewing', () => {
  const f = itemFlow([r('2026-11-02', 'Implementing', 'Implementation'), r('2026-11-03', 'Testing'), r('2026-11-05', null, 'Merge'), r('2026-11-06', 'Done', 'Closed')], SINCE, '2026-12-09')
  assert.deepEqual([f.backwards, f.devDone, f.inColumn], [false, '2026-11-06', { Implementing: 1, Testing: 3 }])
})

test('an open item that went back a column is flagged and keeps counting days', () => {
  const f = itemFlow([r('2026-11-02', 'Implementing', 'Implementation'), r('2026-11-03', 'Testing'), r('2026-11-04', 'Implementing', 'Implementation')], SINCE, '2026-11-06')
  assert.deepEqual([f.backwards, f.devDone, f.done, f.inColumn.Implementing], [true, null, null, 3])
})

test('an item with no revisions in the window is placed by its state', () => {
  assert.deepEqual([flowFromState('Approval').column, flowFromState('Approval').builtNow], ['Reviewing', false])
  assert.equal(flowFromState('Closed').builtNow, true)
  assert.equal(flowFromState('New').column, null)
})

test('cycle time runs from start to built, lead time to Done, per type, for items started in the window', () => {
  const t = cycleTimes([
    item('User Story', { started: '2026-11-02', devDone: '2026-11-04', done: '2026-11-09' }),
    item('Bug', { started: '2026-11-02', devDone: '2026-11-03', done: null }),
    item('Bug', { started: null, startedBefore: true, devDone: '2026-11-03' }),
  ])
  assert.deepEqual([t.cycle.All.n, t.cycle['User Story'].p50, t.cycle.Bug.p50], [2, 2, 1])
  assert.deepEqual([t.lead.All.n, t.lead['User Story'].p50, t.lead.Bug.n], [1, 5, 0])
  assert.equal(t.cycle.Enabler.p50, null)
})

test('aging lists items in a work column now, oldest first, and flags those past p85', () => {
  const a = aging([
    item('Bug', { started: '2026-12-07', column: 'Implementing' }),
    item('Bug', { started: '2026-11-23', column: 'Reviewing' }, { feature: 7, epic: { id: 9 } }),
    item('Bug', { startedBefore: true, column: 'Testing' }),
    item('Bug', { started: '2026-11-02', devDone: '2026-11-05', column: 'Closing' }),
    item('Bug', { started: '2026-11-02', column: null }), // moved back to the backlog
  ], '2026-12-09', 10)
  assert.deepEqual(a.map(x => [x.age, x.overP85, x.column]), [[null, true, 'Testing'], [12, true, 'Reviewing'], [2, false, 'Implementing']])
  assert.deepEqual([a[1].feature, a[1].epic], [7, 9])
  assert.equal(aging([item('Bug', { started: '2026-11-23', column: 'Reviewing' })], '2026-12-09', null)[0].overP85, false)
})

test('time in columns: built items only, columns an item skipped count as 0', () => {
  const t = timeInColumns([
    item('User Story', { started: '2026-11-02', devDone: '2026-11-04', inColumn: { Implementing: 1, Reviewing: 1 } }),
    item('User Story', { started: '2026-11-02', devDone: '2026-11-05', inColumn: { Implementing: 1, Testing: 2 }, backwards: true }),
    item('User Story', { started: '2026-11-02', devDone: null, inColumn: { Implementing: 9 }, backwards: true }),
  ])
  assert.deepEqual([t.items, t.skippedTesting, t.wentBackwards], [2, 1, 2])
  assert.deepEqual(t.columns, [
    { column: 'Implementing', p50: 1, p85: 1, share: 0.4 },
    { column: 'Reviewing', p50: 0, p85: 1, share: 0.2 },
    { column: 'Ready for testing', p50: 0, p85: 0, share: 0 },
    { column: 'Testing', p50: 0, p85: 2, share: 0.4 },
  ])
})

test('throughput counts items built per full week, keeps empty weeks and leaves out this week', () => {
  const items = [
    item('User Story', { devDone: '2026-10-20' }), item('Bug', { devDone: '2026-10-23' }),
    item('Enabler', { devDone: '2026-11-03' }), item('Bug', { devDone: '2026-11-18' }),
  ]
  const weeks = weeklyThroughput(items, SINCE, '2026-11-18')
  assert.deepEqual(weeks.map(w => [w.week, w.total]), [['2026-10-19', 2], ['2026-10-26', 0], ['2026-11-02', 1], ['2026-11-09', 0]])
  assert.equal(weeks[0]['User Story'], 1)
})

test('the simulation replays real weeks; with a share only part of each week counts; it stops at 5 years', () => {
  assert.deepEqual(simulate({ samples: [4], remaining: 10, runs: 3 }).weeks, [3, 3, 3])
  assert.deepEqual(simulate({ samples: [2, 6], remaining: 8, runs: 1, rng: rngOf([0.9]) }).weeks, [2])
  // share 0.5, draws alternating under and over it: 2 of each week's 4 items count
  assert.deepEqual(simulate({ samples: [4], remaining: 4, share: 0.5, runs: 1, rng: rngOf([0, 0.1, 0.9, 0.1, 0.9]) }).weeks, [2])
  assert.deepEqual(simulate({ samples: [0, 1], remaining: 1000, runs: 2, rng: rngOf([0.9]) }), { weeks: [260, 260], capped: 2 })
  assert.equal(simulate({ samples: [0, 0], remaining: 3 }), null)
  assert.equal(simulate({ samples: [], remaining: 3 }), null)
  assert.deepEqual(simulate({ samples: [3], remaining: 0, runs: 2 }).weeks, [0, 0])
})

test("with capacity, each week ahead builds the sampled rate times that week's person-days", () => {
  // 1 item per person-day: a week of 2 person-days builds 2, then the last week's capacity carries on
  assert.deepEqual(simulate({ samples: [1], remaining: 6, capacity: [2, 0, 4], runs: 1 }).weeks, [3])
  assert.deepEqual(simulate({ samples: [1], remaining: 9, capacity: [2, 0, 4], runs: 1 }).weeks, [4])
  // 0.5 per person-day over 3 person-days is 1.5: rounded up when the draw is under 0.5
  assert.deepEqual(simulate({ samples: [0.5], remaining: 2, capacity: [3], runs: 1, rng: rngOf([0, 0.2]) }).weeks, [1])
  assert.deepEqual(simulate({ samples: [0.5], remaining: 2, capacity: [3], runs: 1, rng: rngOf([0, 0.7]) }).weeks, [2])
})

test('forecast dates are Fridays from the week after today', () => {
  const f = forecastDates({ weeks: [1, 2, 2, 3], capped: 1 }, '2026-12-09')
  assert.deepEqual([f.p50.date, f.p70.date, f.p85.date, f.p95.date, f.capped], ['2026-12-25', '2026-12-25', '2027-01-01', '2027-01-01', 1])
  assert.deepEqual(f.p50, { weeks: 2, date: '2026-12-25' })
  assert.equal(forecastDates({ weeks: [1], capped: 0 }, '2026-12-13').p50.date, '2026-12-18') // a Sunday: week 1 is the coming week
  assert.equal(forecastDates({ weeks: [0, 0], capped: 0 }, '2026-12-09').p95.date, '2026-12-09')
  assert.equal(forecastDates(null, '2026-12-09'), null)
})

test("a target's own weekly builds start the week its first item started, or the window start for work in progress", () => {
  const weeks = weeklyThroughput([], SINCE, '2026-11-16')
  const kids = [item('User Story', { started: '2026-10-26', devDone: '2026-10-28' }), item('User Story', { started: '2026-10-27', devDone: '2026-11-04' })]
  assert.deepEqual(ownSamples(kids, weeks), [1, 1, 0])
  assert.deepEqual(ownSamples([item('Bug', { startedBefore: true, devDone: '2026-10-20' })], weeks), [1, 0, 0, 0])
  assert.equal(ownSamples([item('Bug', { started: null })], weeks), null)
})

test("the forecast uses the target's own pace when it has one, and otherwise the team's at each share", () => {
  const pace = counts => ({ counts, rates: null })
  const today = '2026-12-09'
  const own = forecastFor({ remaining: 3, own: pace([1, 2, 1]), team: pace([9]), share: 0.5, today, rng: rngOf([0.5]) })
  assert.deepEqual([own.basis, own.byCapacity, own.dates.p50.weeks], ['own', false, 2])
  const fresh = forecastFor({ remaining: 3, own: pace([0, 0, 0, 0]), team: pace([2, 3]), today })
  assert.deepEqual([fresh.basis, fresh.reason, fresh.byShare.map(s => s.share)], ['team', 'worked on for 4 weeks with nothing built yet', SHARES])
  assert.ok(fresh.byShare[0].dates.p50.date)
  assert.equal(forecastFor({ remaining: 3, own: pace([0, 0, 1]), team: pace([2]), today }).reason, 'something built in only 1 of 3 weeks')
  assert.equal(forecastFor({ remaining: 3, own: pace([2, 2]), team: pace([2]), today }).reason, 'only 2 full weeks of its own history')
  assert.deepEqual(forecastFor({ remaining: 3, team: pace([2]), share: 0.5, today }).byShare.map(s => s.share), [0.5])
  assert.equal(forecastFor({ remaining: 3, team: pace([0]), today }).byShare[0].dates, null)
  assert.equal(forecastFor({ remaining: 0, team: pace([2]), today }).reason, 'nothing left to build')
  // with capacity: a week ahead with nobody in builds nothing
  const byCap = forecastFor({ remaining: 4, team: { counts: [4], rates: [1] }, share: 1, ahead: [0, 4], today })
  assert.deepEqual([byCap.byCapacity, byCap.byShare[0].dates.p50.weeks], [true, 2])
})

test("a target counts its team's items built now, still to build by feature, and other teams' items apart", () => {
  const kid = (id, feature, flow, extra = {}) => ({ id, title: 't', type: 'User Story', state: 'New', area: 'BigChange\\Finance\\Midas', feature, featureTitle: `F${feature}`, created: '2026-09-01T10:00:00Z', flow, ...extra })
  const c = targetCounts([
    kid(1, 10, { builtNow: true, column: 'Done' }),
    kid(2, 10, { builtNow: false, column: 'Implementing', devDone: '2026-11-04' }), // reopened
    kid(3, 10, { builtNow: false, column: null }),
    kid(4, 11, { builtNow: true, column: 'Closing' }), // waiting for a release
    kid(5, 11, { builtNow: false, column: null }, { area: 'BigChange\\Finance\\Other' }),
  ])
  assert.deepEqual([c.items, c.built, c.remaining, c.inProgress, c.notStarted], [4, 2, 2, 1, 1])
  assert.deepEqual(c.byFeature, [{ feature: 10, title: 'F10', remaining: 2, inProgress: 1, notStarted: 1, oldestCreated: '2026-09-01' }])
  assert.deepEqual(c.otherTeams.map(o => o.id), [5])
})

test("an epic's share is its built items over the team's, across the weeks it was built, gaps included", () => {
  const e = { id: 1, title: 'Quotes' }, g = { id: 2, title: 'Pay' }
  const items = [
    item('User Story', { devDone: '2026-10-20' }, { epic: e }), item('Bug', { devDone: '2026-10-27' }), item('Bug', { devDone: '2026-10-28' }),
    item('User Story', { devDone: '2026-11-03' }, { epic: e }), item('User Story', { devDone: '2026-11-10' }, { epic: e }), item('Bug', { devDone: '2026-10-21' }, { epic: g }),
  ]
  const s = epicShares(items, weeklyThroughput(items, SINCE, '2026-11-10'))
  assert.deepEqual(s.map(x => [x.id, x.built, x.weeks, x.perWeek, x.share]), [[1, 2, 3, 0.7, 0.4], [2, 1, 1, 1, 0.5]])
})

test('arguments: one id or --items, a share as 0.5 or 50%, and anything unclear is refused', () => {
  const p = a => parseArgs(a, '2026-12-09')
  assert.deepEqual(p(['--today', '2026-12-01', '#12345', '--share', '50%']), { targetId: 12345, items: null, share: 0.5, since: null, today: '2026-12-01', org: 'bigchange', project: 'BigChange', asPlanned: false })
  assert.deepEqual([p(['--items', '8']).items, p(['--items', '8']).targetId], [8, null])
  assert.equal(p(['--share', '0.25']).share, 0.25)
  for (const bad of [['--items', 'ten'], ['--items', '0'], ['--share', '50'], ['--share', 'half'], ['--share', '0'], ['--since', '--today', '2026-12-01'],
    ['--since', '4/11/2026'], ['123', '--items', '4'], ['123', '456'], ['--weeks', '3'], ['epic']])
    assert.throws(() => p(bad), undefined, bad.join(' '))
})

test('new work is forecast at the shares recent epics really got, and at half the team', () => {
  const epic = (share, weeks, built = 20) => ({ share, weeks, built })
  assert.deepEqual(sharesFrom([epic(0.21, 7), epic(0.15, 6), epic(0.12, 4), epic(0.34, 1), epic(0.05, 7, 7), epic(0.03, 4, 3)]), [0.5, 0.21, 0.15])
  assert.deepEqual(sharesFrom([epic(0.6, 5)]), [0.6, 0.5])
  assert.deepEqual(sharesFrom([epic(0.34, 1)]), SHARES)
})

test('epics grow from what they still had to build when work began, to what that became', () => {
  const it = (created, more = {}) => ({ created, closed: null, removedOn: null, flow: null, ...more })
  const pushed = {
    id: 1, title: 'Pushed on', built: 12,
    items: [
      it('2026-10-01', { flow: { startedBefore: true } }),
      ...Array.from({ length: 7 }, () => it('2026-10-01')),
      it('2026-10-01', { removedOn: '2026-11-05' }), // planned, then removed
      it('2026-10-01', { closed: '2026-10-10' }), // built before the window: not still to build
      it('2026-10-01', { removedOn: '2026-10-05' }), // removed before the window
      it('2026-11-02'), it('2026-11-03'), it('2026-11-20', { removedOn: '2026-11-21' }), // two added, one added and removed
    ],
  }
  assert.deepEqual(epicGrowth([pushed], '2026-10-19', '2026-12-09'),
    [{ id: 1, title: 'Pushed on', from: '2026-10-19', planned: 9, removed: 1, added: 2, became: 10, factor: 1.11 }])
  // a bucket nobody pushed on, a small plan, and an epic started too recently are left out
  assert.deepEqual(epicGrowth([{ ...pushed, built: 3 }], '2026-10-19', '2026-12-09'), [])
  assert.deepEqual(epicGrowth([{ ...pushed, items: pushed.items.slice(2) }], '2026-10-19', '2026-12-09'), [])
  const fresh = { ...pushed, items: pushed.items.filter(i => !i.closed).map((i, k) => (k === 0 ? { ...i, flow: { started: '2026-11-23' } } : i)) }
  assert.deepEqual(epicGrowth([fresh], '2026-10-19', '2026-12-09'), [])
})

test('with growth, each run scales the items left by one past epic, drawn at random', () => {
  // 4 items a week: 4 planned items grown by 2 take 2 weeks, by 1 take 1
  assert.deepEqual(simulate({ samples: [4], remaining: 4, growth: [2, 1], runs: 2, rng: rngOf([0, 0, 0, 0.9, 0]) }).weeks, [2, 1])
  const f = forecastFor({ remaining: 4, team: { counts: [4], rates: null }, share: 1, growth: [2], today: '2026-12-09' })
  assert.equal(f.byShare[0].dates.p50.weeks, 2)
})

test('--as-planned forecasts the items as they are, without growth', () => {
  assert.equal(parseArgs(['--items', '12', '--as-planned'], '2026-12-09').asPlanned, true)
  assert.equal(parseArgs(['--items', '12'], '2026-12-09').asPlanned, false)
})
