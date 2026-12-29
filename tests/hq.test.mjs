import test from 'node:test'
import assert from 'node:assert/strict'
import { dashboard, recommendations, density } from '../src/hq.mjs'
import { locations } from '../src/geo.mjs'
import { questsFor } from '../src/journal.mjs'

test('each recommendation carries only the keys and aggregated supplies for that location', () => {
  const active = [
    'Мелочь, а приятно',
    'Устойчивый сигнал',
    'Проверка на вшивость',
    'Посылка из прошлого',
  ]
  const quests = questsFor({}, 'customs').map((q) => ({
    ...q,
    status: active.includes(q.title) ? 'active' : 'done',
  }))
  const ranks = recommendations(quests)
  const rank = (map) => ranks.find((r) => r.map === map)
  assert.equal(rank('woods').items.find((i) => i.title.includes('MS2000')).count, 4)
  assert.ok(rank('customs').keys.some((k) => k.locks.some((l) => l.title === 'Ключ от спецтехники')))
  assert.equal(rank('factory').items.length, 1)
  for (const { map, items, keys } of ranks) assert.ok([...items, ...keys].every((r) => r.map === map))
})
test('rank distinct active quests by map, ignore missing points and inactive quests', () => {
  const q = (status, ...maps) => ({
    title: 'name',
    status,
    objectives: [{ points: maps.map((map) => ({ map })) }],
  })
  const ranks = recommendations([
    q('active', 'customs', 'woods', 'customs'),
    q('active', 'customs'),
    q('done', 'woods'),
    q('failed', 'woods'),
    q('active'),
  ])
  assert.deepEqual(
    ranks.map((r) => [r.map, r.titles.length]),
    [
      ['customs', 2],
      ['woods', 1],
    ],
  )
})
test('dashboard combines log and route once, respects calendar, overrides and profile', () => {
  const day = new Date(2026, 11, 29).getTime()
  const run = (i, Outcome, Mode = 'Pve') => ({
    Start: day + i,
    End: day + i + 90000,
    Map: 'customs',
    Mode,
    Outcome,
  })
  const points = [
    { X: 1, Z: 2 },
    { X: 4, Z: 6 },
  ]
  const history = [{ ...run(1, 'Survived'), Points: points }]
  const logs = [
    run(1, 'Survived'),
    run(2),
    run(3, 'Survived'),
    run(4, 'Killed', 'Regular'),
    run(5, 'Transit'),
    run(-1),
    run(-9 * 86400000),
    { ...run(8), EstimatedEnd: true },
  ]
  const read = (period) => dashboard(history, logs, { [day + 1]: 'Killed' }, 'Pve', period, day)
  const s = read('today')
  assert.deepEqual([s.runs.length, s.known, s.survived, s.length, s.duration], [4, 2, 1, 5, 360000])
  assert.deepEqual(s.byMap.get('customs').deaths, [points[1]])
  assert.equal(read('week').runs.length, 5)
  assert.equal(read('all').runs.length, 6)
})
test('heat raster has a transparent background and peaks on the densest coordinates', () => {
  assert.equal(density([], locations.customs), null)
  const a = { X: 45, Z: 75 },
    b = { X: 310, Z: -20 }
  const {
    pixels,
    width,
    height,
    bounds: [[south, west], [north, east]],
  } = density([a, a, b], locations.customs)
  const color = ({ X, Z }) => {
    const i =
      Math.round(((north - Z) * height) / (north - south)) * width +
      Math.round(((X - west) * width) / (east - west))
    return [...pixels.slice(i * 4, i * 4 + 4)]
  }
  assert.ok(color(a)[1] < color(b)[1])
  assert.equal(color({ X: 500, Z: 0 })[3], 0)
})
