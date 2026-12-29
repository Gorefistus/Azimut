import test from 'node:test'
import assert from 'node:assert/strict'
import { level, normal, cluster, fits, latlng } from '../src/geo.mjs'
import points from '../src/points.json' with { type: 'json' }
test('world axes and floor by building', () => {
  assert.deepEqual(latlng({ x: 14, z: -12 }), [-12, 14])
  for (const [x, y, z, f] of [
    [178, 3, 160, 2],
    [178, 6, 160, 3],
    [625, -1, -128, 0],
    [267, 13, -16, 4],
    [-206, 8, -110, 2],
    [415, 2, 38, 1],
    [600, 10, 10, 1],
  ])
    assert.equal(level({ x, y, z }), f)
  assert.equal(fits({ x: 1450, z: 100 }), false)
})
test('point catalogue', () => {
  assert.equal(normal('ЗБ-1011'), normal('ZB 1011'))
  assert.ok(
    points.every((p) => p.title && Number.isFinite(p.y) && fits(p)),
    JSON.stringify(points.filter((p) => !fits(p)).slice(0, 2)),
  )
  assert.equal(cluster(points, 2).flat().length, points.length)
})
