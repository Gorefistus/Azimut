import test from 'node:test'
import assert from 'node:assert/strict'
import { questsFor } from '../src/journal.mjs'
import { locations } from '../src/geo.mjs'
import { builtIn } from '../src/quest-locale.mjs'
import {
  supplies,
  collected,
  adjustItems,
  proximity,
  toHide,
  updateHidden,
} from '../src/supplies.mjs'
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
test('one click skips one unpacked unit, Shift hides the rest, old hidden rows survive', () => {
  const quests = [active('Мелочь, а приятно'), active('Устойчивый сигнал')]
  const read = (hidden) => supplies(quests, false, JSON.parse(JSON.stringify(hidden)))
  const row = read({}).items[0]
  const marks = adjustItems(row, 2)
  let hidden = {}
  for (let i = 1; i <= 2; i++) {
    const single = toHide(read(hidden).items[0], marks, false)
    hidden = updateHidden(hidden, [single], true)
    const { items, skipped } = read(hidden)
    assert.equal(items[0].count, 4 - i)
    assert.equal(collected(items[0], marks), 2)
    assert.equal(skipped[0].count, i)
  }
  const rest = toHide(read(hidden).items[0], marks, true)
  const all = updateHidden(hidden, [rest], true)
  assert.equal(read(all).items.length, 0)
  assert.equal(read(all).skipped[0].count, 4)
  assert.deepEqual(updateHidden(all, read(all).skipped, false), {})
  assert.equal(
    read(Object.fromEntries(Object.keys(all).map((id) => [id, true]))).skipped[0].count,
    4,
  )
})
test('hiding gear only removes contributions from the current quests and map', () => {
  const first = active('Мелочь, а приятно')
  const second = active('Устойчивый сигнал')
  const watch = active('Проверка на вшивость')
  const { items, keys } = supplies([first, watch])
  const hidden = updateHidden({}, [...items, ...keys], true)
  const quests = [first, second, watch]
  const mixed = supplies(quests, false, hidden)
  assert.equal(mixed.items.find((row) => row.map === 'woods').count, 1)
  assert.equal(mixed.skipped.find((row) => row.map === 'woods').count, 3)
  assert.equal(mixed.keys.length, 0)
  const restored = updateHidden(hidden, mixed.skipped, false)
  assert.deepEqual(restored, {})
  assert.equal(supplies(quests, false, restored).items.find((row) => row.map === 'woods').count, 4)
  assert.equal(supplies(quests, false, restored).keys.length, 1)
  const copies = {
    ...first,
    kit: {
      ...first.kit,
      needs: [...first.kit.needs, ...first.kit.needs.map((n) => ({ ...n, map: 'customs' }))],
    },
  }
  const otherMap = supplies([copies], false, hidden)
  assert.deepEqual(
    otherMap.items.map((row) => row.map),
    ['customs'],
  )
  const shared = supplies([watch, { ...watch, id: 'later' }], false, hidden)
  assert.equal(shared.keys.length, 1)
  assert.equal(shared.skipped.length, 1)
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
