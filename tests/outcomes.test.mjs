import assert from 'node:assert/strict'
import test from 'node:test'
import { outcomes, recordDefault, resolveRaids, outcomeOf, validDefault } from '../src/outcomes.mjs'
import { dashboard } from '../src/hq.mjs'

const run = { Start: 1000, End: 61000, Map: 'customs', Mode: 'Pve', Points: [{ X: 1, Z: 2 }] }
test('first launch excludes earlier routes and log-only raids without discarding them', () => {
  const old = { ...run, Outcome: 'Killed' }
  const overlap = { ...run, Start: 62000, End: 90000, Outcome: 'Survived' }
  const routes = [old, overlap]
  const logs = [
    { ...old, Start: 50, Points: [] },
    { ...old, Start: 250, EstimatedEnd: true, End: 83000 },
    { ...old, Start: 91000, End: 99000, Points: [] },
  ]
  const visible = resolveRaids(routes, logs, {}, 70000)
  assert.deepEqual(visible.history.map((r) => r.Start), [62000])
  assert.deepEqual(visible.logRaids.map((r) => r.Start), [91000])
  const hq = dashboard(visible.history, visible.logRaids, {}, 'Pve', 'all', 0)
  assert.equal(hq.known, 2)
  assert.equal(hq.byMap.get('customs').deaths.length, 0)
  assert.equal(hq.byMap.get('customs').visits.length, 1)
  const all = resolveRaids(routes, logs, {}, 0)
  assert.equal(all.history.length, 2)
  assert.equal(all.logRaids.length, 3)
})
test('default is Killed and all seven outcomes or Unknown are available', () => {
  assert.equal(validDefault(undefined), 'Killed')
  assert.equal(validDefault('bad'), 'Killed')
  for (const choice of [...Object.keys(outcomes), '']) {
    const saved = recordDefault({}, run, choice)
    assert.equal(saved[run.Start], choice)
    assert.equal(recordDefault(saved, run, 'Runner'), saved)
    assert.equal(outcomeOf(resolveRaids([], [], saved).resolve(run)), choice)
  }
  assert.deepEqual(recordDefault({}, { ...run, Outcome: 'Survived' }, 'Killed'), {})
})
test('manual > late log > captured default, with no backfill and matching heat and survival', () => {
  const old = { ...run, Start: 1 }
  const saved = recordDefault({}, run, 'Killed')
  const stats = (logs = [], manual = {}) => {
    const resolved = resolveRaids([old, run], logs, saved)
    assert.equal(outcomeOf(resolved.history[0]), '')
    return dashboard(resolved.history, resolved.logRaids, manual, 'Pve', 'all', 0)
  }
  const defaults = stats()
  assert.equal(defaults.known, 1)
  assert.equal(defaults.survived, 0)
  assert.equal(defaults.byMap.get('customs').deaths.length, 1)
  const late = [{ ...run, Points: [], Outcome: 'Survived' }]
  assert.equal(stats(late).survived, 1)
  assert.equal(stats(late).byMap.get('customs').deaths.length, 0)
  assert.equal(stats(late, { 1000: 'Killed' }).survived, 0)
  assert.equal(stats(late, { 1000: 'Transit' }).known, 0)
})
