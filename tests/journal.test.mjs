import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeChanges, questsFor, withCallouts, nearest, startSeason } from '../src/journal.mjs'
import { locations } from '../src/geo.mjs'
import catalog from '../src/quests.json' with { type: 'json' }
import customs from '../src/points.json' with { type: 'json' }
import maps from '../src/other-points.json' with { type: 'json' }
test('an older log cannot reset a manual decision or leak across profiles', () => {
  const ID = catalog.find((q) => q.title === 'Проверка на вшивость').id
  const initial = { Pve: { [ID]: { status: 'done', at: 10, manual: true } } }
  const event = { ID, Mode: 'Pve', Status: 'active', At: 5 }
  const book = mergeChanges(initial, [
    event,
    { ...event, Mode: 'PvpSeason' },
    { ...event, Mode: 'unknown' },
  ])
  assert.equal(book.Pve[ID].status, 'done')
  assert.equal(book.PvpSeason[ID].status, 'active')
  assert.equal(book.Regular, undefined)
  assert.equal(book.unknown, undefined)
  const next = mergeChanges(book, [{ ...event, At: 11 }])
  assert.equal(next.Pve[ID].status, 'active')
  assert.equal(initial.Pve[ID].status, 'done')
  const quest = (map) => questsFor(next.Pve, map).find((q) => q.id === ID)
  assert.equal(quest('customs').targets.length, 1)
  assert.equal(quest('woods').targets.length, 0)
})
test('season boundary clears old cached quests and survives delayed replay', () => {
  const [a, b, c] = catalog.map((q) => q.id)
  const old = { status: 'active', at: 10 }
  const book = {
    Regular: { [a]: old },
    Pve: { [a]: old },
    PvpSeason: {
      [a]: old,
      [b]: { ...old, manual: true },
      [c]: { status: 'done', at: 31, manual: true, log: old },
    },
  }
  const fresh = startSeason(book, 20)
  assert.deepEqual(Object.keys(fresh.PvpSeason), [c])
  assert.equal(fresh.PvpSeason[c].log, undefined)
  assert.equal(fresh.Pve, book.Pve)
  assert.equal(fresh.Regular, book.Regular)
  const event = { Mode: 'PvpSeason', ID: a, At: 10, Status: 'active' }
  const next = mergeChanges(JSON.parse(JSON.stringify(fresh)), [event, { ...event, ID: b, At: 20 }])
  assert.equal(next.PvpSeason[a], undefined)
  assert.equal(next.PvpSeason[b].status, 'active')
  assert.equal(startSeason(next, 5), next)
})
test('quest and callout coverage', () => {
  assert.equal(new Set(catalog.map((q) => q.id)).size, catalog.length)
  for (const q of catalog) {
    assert.ok(q.title)
    for (const o of q.objectives) {
      assert.ok(o.hint && !o.hint.includes('undefined'))
      for (const p of o.points) assert.ok(locations[p.map] && Number.isFinite(p.x + p.y + p.z))
    }
  }
  for (const [id, base] of Object.entries({ customs, ...maps })) {
    const points = withCallouts(base, id)
    assert.ok(nearest(points, { x: 0, z: 0 }).length > 0, id)
    assert.ok(!points.some((p) => p.type === 'quest'))
    if (id === 'customs') assert.equal(nearest(points, { x: 89, z: -150 })[0].title, 'Крэкхаус')
    if (id === 'reserve') assert.equal(nearest(points, { x: 148, z: -125 })[0].title, 'Ладья')
  }
})
