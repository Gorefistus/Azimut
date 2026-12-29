import test from 'node:test'
import assert from 'node:assert/strict'
import { raidStats } from '../src/report.mjs'
test('report measures the polyline in X/Z and time between log markers', () => {
  const run = {
    Start: 9000,
    End: 75000,
    Points: [
      { X: 1, Z: 2, Y: 234 },
      { X: 4, Z: 6, Y: 0 },
      { X: 1, Z: 2, Y: 0 },
    ],
  }
  assert.deepEqual(raidStats(run), { duration: '01:06', distance: '10 м', count: 3 })
  assert.equal(raidStats({ ...run, Points: run.Points.slice(0, 1) }).distance, '—')
  assert.deepEqual(raidStats({ Start: 1, End: 10800001, Points: null }), {
    duration: '—',
    distance: '—',
    count: 0,
  })
})
