import test from 'node:test'
import assert from 'node:assert/strict'

// Node runs each test file in a separate process. Set the locale before loading the app.
process.env.AZIMUT_LANG = 'en'

test('English raid reports use metric units and US number formatting', async () => {
  const { raidStats } = await import('../src/report.mjs')
  const run = {
    Start: 1000,
    End: 62000,
    Points: [
      { X: 0, Z: 0 },
      { X: 1234, Z: 0 },
    ],
  }
  assert.deepEqual(raidStats(run), { duration: '01:01', distance: '1,234 m', count: 2 })
  assert.equal(raidStats({ ...run, Points: [] }).distance, '—')
})

test('English dashboard keeps the same period IDs', async () => {
  const { periods } = await import('../src/hq.mjs')
  assert.deepEqual(periods, { today: 'Today', week: '7 days', all: 'All time' })
})
