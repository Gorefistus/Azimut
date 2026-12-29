import test from 'node:test'
import assert from 'node:assert/strict'
import customs from '../src/points.json' with { type: 'json' }
import others from '../src/other-points.json' with { type: 'json' }
import source from '../src/locations.json' with { type: 'json' }

// Each node:test file runs in its own process. Set the locale before loading the app.
process.env.AZIMUT_LANG = 'en'
const { locations, floorName } = await import('../src/geo.mjs')
const { withCallouts, nearest, modes, states, questsFor } = await import('../src/journal.mjs')
const { secondaryLabels } = await import('../src/map-locale.mjs')

function english(text) {
  assert.ok(text?.trim())
  assert.doesNotMatch(text, /[а-яё�]|undefined|\\$/i)
}

test('English map data preserves coordinates, factions and floor boundaries', () => {
  for (const [id, base] of Object.entries({ customs, ...others })) {
    const map = locations[id]
    english(map.title)
    map.labels.forEach((label) => english(label.title))
    assert.deepEqual(map.layers, source[id].layers)
    assert.deepEqual(map.bounds, source[id].bounds)
    const original = base.filter((p) => p.type !== 'quest')
    const localized = withCallouts(base, id)
    assert.ok(localized.length >= original.length)
    for (const [index, p] of localized.entries()) {
      english(p.title)
      if (p.hint) english(p.hint)
      const before = original[index]
      if (!before) {
        assert.equal(p.type, 'label')
        continue
      }
      assert.ok(!before.title.endsWith('\\'), before.title)
      for (const key of ['type', 'x', 'y', 'z', 'side']) assert.equal(p[key], before[key])
    }
  }
  assert.equal(floorName(0, locations.icebreaker), '0')
  assert.equal(floorName(0, locations.customs), '−1')
})

test('English callouts and quest states are used in live and historical views', () => {
  const points = withCallouts(customs, 'customs')
  assert.equal(nearest(points, { x: 89, z: -150 })[0].title, 'Crack House')
  assert.equal(nearest(withCallouts(others.reserve, 'reserve'), { x: 148, z: -125 })[0].title, 'White Rook')
  assert.equal(points.filter((p) => p.type === 'label' && secondaryLabels.has(p.title)).length, 4)
  assert.ok(points.some((p) => p.type === 'key' && p.title === 'Machinery key'))
  assert.ok(points.some((p) => p.type === 'exit' && p.title === 'ZB-1011'))
  Object.values(modes).forEach(english)
  Object.values(states).forEach(english)
  const missing = questsFor({ unknown: { status: 'active' } }, 'customs').find((q) => q.missing)
  english(missing.title)
})
