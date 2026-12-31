import test from 'node:test'
import assert from 'node:assert/strict'
import { questsFor } from '../src/journal.mjs'
import { recommendations } from '../src/hq.mjs'
import { supplies, collected, adjustItems, consumedPacking, proximity } from '../src/supplies.mjs'

const active = { route: { status: 'active' } }
const objective = (id, map = 'woods', count = 1) => ({
  id,
  count,
  hint: 'Mark',
  points: [{ map, x: 0, y: 0, z: 0 }],
})
const task = (objectives) => ({
  catalog: [{ id: 'route', title: 'Route', objectives }],
  kit: {
    route: {
      needs: objectives.map((o) => ({
        objectiveId: o.id,
        kind: 'mark',
        code: 'marker',
        map: o.points[0].map,
        count: o.count,
        title: 'MS2000',
      })),
      keys: objectives.map((o) => ({
        objectiveId: o.id,
        map: o.points[0].map,
        locks: [{ id: 'door', title: 'Key' }],
      })),
    },
  },
})
const read = (data, progress = {}) => questsFor(active, 'woods', progress, data)

test('marking two of three locations leaves one pin, one marker and the shared key', () => {
  const data = task(['one', 'two', 'three'].map((id) => objective(id)))
  const progress = { 'route:one': 1, 'route:two': 1 }
  const quests = read(data, progress)
  assert.deepEqual(
    quests[0].targets.map((p) => p.objectiveId),
    ['three'],
  )
  assert.equal(quests[0].objectives.filter((o) => o.complete).length, 2)
  const [rank] = recommendations(quests)
  assert.equal(rank.items[0].count, 1)
  assert.equal(rank.keys.length, 1)
  assert.equal(
    proximity(read(data)[0].targets, { x: 0, y: 0, z: 0 }, new Set(), 5).alerts.length,
    3,
  )
  const done = read(data, { ...progress, 'route:three': 1 })
  assert.equal(done[0].status, 'active')
  assert.deepEqual(done[0].targets, [])
  assert.deepEqual(recommendations(done), [])
  assert.deepEqual(supplies(done), { items: [], keys: [], skipped: [] })
  assert.equal(recommendations(read(data))[0].items[0].count, 3)
})

test('counted objective keeps pins and keys until the last unit and consumes only packed units', () => {
  const data = task([objective('first', 'woods', 3)])
  const before = read(data)
  const [row] = supplies(before).items
  const packed = { ...adjustItems(row, 2), 'key:woods:door': 1 }
  const changes = consumedPacking(before[0], 'first', 2, packed)
  assert.deepEqual(changes, { 'route:marker': 0 })
  const partial = read(data, { 'route:first': 2 })
  const [remaining] = supplies(partial).items
  assert.equal(remaining.count, 1)
  assert.equal(collected(remaining, { ...packed, ...changes }), 0)
  assert.equal(supplies(partial).keys.length, 1)
  assert.equal(partial[0].targets[0].progress, 2)
  assert.equal(partial[0].targets[0].count, 3)
  assert.deepEqual(consumedPacking(partial[0], 'first', 1, packed), {})
  assert.deepEqual(recommendations(read(data, { 'route:first': 3 })), [])
})

test('completion on one map keeps the other packing ID and restores after data reorder', () => {
  const first = objective('one')
  const second = objective('two', 'customs')
  const data = task([first, second])
  const [row] = supplies(read(data)).items.filter((n) => n.map === 'customs')
  const marks = adjustItems(row, 1)
  assert.deepEqual(marks, { 'route:customs:marker': 1 })
  const updated = read(task([second, first]), { 'route:one': 1 })
  assert.deepEqual(updated[0].targets, [])
  const ranks = recommendations(updated)
  assert.deepEqual(
    ranks.map((r) => r.map),
    ['customs'],
  )
  assert.equal(collected(ranks[0].items[0], marks), 1)
  assert.deepEqual(consumedPacking(read(data)[0], 'one', 1, marks), {})
})

test('refresh clamps old counts, ignores missing objectives and never uses another kit', () => {
  const data = task([objective('one')])
  const [updated] = read(data, { 'route:one': 1000 })
  assert.equal(updated.objectives[0].progress, 1)
  const [other] = read(task([objective('two')]), { 'route:one': 1, 'route:two': -2 })
  assert.equal(other.objectives[0].progress, 0)
  const [missing] = read({ catalog: [], kit: {} }, { 'route:one': 1 })
  assert.equal(missing.missing, true)
  assert.equal(missing.kit, null)
  assert.deepEqual(recommendations([missing]), [])
})

test('one packed marker can be used by either quest on the same map', () => {
  const a = read(task([objective('first')]))[0]
  const b = { ...read(task([objective('second')]))[0], id: 'other' }
  const c = { ...read(task([objective('third', 'customs')]))[0], id: 'customs' }
  const quests = [a, b, c]
  const marks = { 'route:marker': 1, 'customs:marker': 1 }
  assert.deepEqual(consumedPacking(b, 'second', 1, marks, quests), { 'route:marker': 0 })
  const all = { ...marks, 'other:marker': 1 }
  assert.deepEqual(consumedPacking(b, 'second', 1, all, quests), { 'other:marker': 0 })
  assert.deepEqual(consumedPacking(b, 'second', 1, { 'customs:marker': 1 }, quests), {})
})
