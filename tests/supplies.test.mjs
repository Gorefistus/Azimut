import test from 'node:test'
import assert from 'node:assert/strict'
import { questsFor } from '../src/journal.mjs'
import { locations } from '../src/geo.mjs'
import { builtIn } from '../src/quest-locale.mjs'
import { supplies, collected, adjustItems, proximity } from '../src/supplies.mjs'
const quests = questsFor({}, 'customs')
const active = (title) => ({ ...quests.find((q) => q.title === title), status: 'active' })
test('Kappa and Collector use the same quests as the main journal', () => {
  for (const mode of ['Regular', 'Pve', 'PvpSeason']) {
    const data = builtIn(mode)
    const journal = questsFor({}, 'customs', {}, data)
    const required = journal.filter((q) => q.kit?.kappa)
    assert.ok(required.length > 0)
    assert.equal(required.length, Object.values(data.kit).filter((entry) => entry.kappa).length)
    const collectors = journal.filter((q) => q.kit?.collector)
    assert.equal(collectors.length, 1)
    const collection = supplies(journal, true)
    assert.equal(collection.items.length, new Set(collectors[0].kit.needs.map((n) => n.code)).size)
    assert.ok(collection.items.length > 0 && collection.items.every((r) => r.fir))
    assert.equal(supplies(journal).items.length, 0)
  }
})
test('packing list includes raid supplies and ignores handovers, pickups and weapon builds', () => {
  const quest = active('Мелочь, а приятно')
  const { items } = supplies([quest])
  const row = items.find((n) => n.title.includes('MS2000'))
  assert.equal(row.map, 'woods')
  assert.equal(row.count, 3)
  assert.equal(collected(row, adjustItems(row, 1)), 1)
  assert.equal(collected(row, adjustItems(row, 99)), 3)
  assert.equal(supplies([quest, active('Устойчивый сигнал')]).items[0].count, 4)
  assert.equal(supplies([{ ...quest, status: 'done' }]).items.length, 0)
  const watch = active('Проверка на вшивость')
  const w = supplies([watch])
  assert.equal(w.items.length, 0)
  assert.equal(w.keys[0].locks[0].title, 'Ключ от спецтехники')
  assert.equal(
    supplies([
      active('Санэпиднадзор. Часть 2'),
      active('Коллекционер'),
      active('Оружейник. АКС-74У'),
    ]).items.length,
    0,
  )
  const delivery = supplies([active('Посылка из прошлого')]).items
  assert.equal(delivery.length, 1)
  assert.equal(delivery[0].map, 'factory')
  assert.ok(
    !supplies([active('Клуб по интересам')]).items.some((r) =>
      r.title.startsWith('Крышка ствольной'),
    ),
  )
})
test('keys with alternatives stay grouped, with a known map and valid pins when available', () => {
  const all = supplies(quests.map((q) => ({ ...q, status: 'active' })))
  assert.ok(all.keys.some((k) => k.locks.length > 1))
  for (const key of all.keys) {
    assert.ok(locations[key.map])
    for (const lock of key.locks)
      assert.ok(lock.title && lock.points.every((p) => Number.isFinite(p.x + p.y + p.z)))
  }
  assert.ok(
    all.items.every(
      (i) =>
        locations[i.map] &&
        ['plant', 'mark', 'use'].includes(i.kind) &&
        i.count > 0 &&
        !/undefined|�/.test(i.title),
    ),
  )
})
test('one alert per objective with re-entry hysteresis and vertical distance', () => {
  const targets = [
    { x: 0, y: 0, z: 0, id: 'q', hint: 'h' },
    { x: 2, y: 0, z: 0, id: 'q', hint: 'h' },
  ]
  let inside = new Set()
  const next = (x, y = 0) => {
    const a = proximity(targets, { x, y, z: 0 }, inside, 50)
    inside = a.inside
    return a.alerts.length
  }
  assert.deepEqual(
    [next(0, 70), next(40), next(25), next(62), next(48), next(99), next(45)],
    [0, 1, 0, 0, 0, 0, 1],
  )
})
