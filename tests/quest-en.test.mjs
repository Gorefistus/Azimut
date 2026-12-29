import test from 'node:test'
import assert from 'node:assert/strict'
import ru from '../src/quests.json' with { type: 'json' }
import kit from '../src/quest-kit.json' with { type: 'json' }

process.env.AZIMUT_LANG = 'en'
const { questsFor } = await import('../src/journal.mjs')
const { supplies, details } = await import('../src/supplies.mjs')
const quests = questsFor({}, 'customs')
const byId = new Map(quests.map((q) => [q.id, q]))
function english(text) {
  assert.ok(text?.trim())
  assert.doesNotMatch(text, /[\p{Script=Cyrillic}�]|undefined/u)
}

test('English quest titles and objective hints preserve all targets and IDs', () => {
  assert.equal(byId.size, ru.length)
  for (const q of ru) {
    const translated = byId.get(q.id)
    english(translated.title)
    assert.equal(translated.objectives.length, q.objectives.length)
    translated.objectives.forEach((o, i) => {
      english(o.hint)
      assert.deepEqual(o.points, q.objectives[i].points)
    })
  }
  const watch = byId.get('5936da9e86f7742d65037edf')
  assert.equal(watch.title, 'Background Check')
  assert.match(watch.targets[0].hint, /bronze pocket watch.*Possible location/)
  const wheels = byId.get('673f4e956f1b89c7bc0f56ef')
  assert.match(wheels.objectives[1].hint, /^Optional · /)
})

test('English keys and loadouts preserve every item option and packing ID', () => {
  for (const [id, source] of Object.entries(kit)) {
    const entry = details(id)
    assert.equal(entry.needs.length, source.needs.length)
    entry.needs.forEach((n, i) => {
      english(n.title)
      const original = source.needs[i]
      assert.equal(n.code, original.code)
      assert.equal(n.options?.length, original.options?.length)
      n.options?.forEach(english)
    })
    assert.equal(entry.keys.length, source.keys.length)
    entry.keys.forEach(({ locks }, i) => {
      const original = source.keys[i].locks
      assert.equal(locks.length, original.length)
      locks.forEach((key, j) => {
        english(key.title)
        assert.equal(key.id, original[j].id)
      })
    })
  }
  const active = quests.map((q) => ({ ...q, status: 'active' }))
  const { items, keys } = supplies(active)
  assert.ok(keys.some((k) => k.locks.some((l) => l.title === 'Machinery key')))
  assert.ok(items.some((n) => n.title === 'MS2000 Marker'))
  for (const row of [...items, ...supplies(quests, true).items])
    for (const part of row.parts) english(part.action)
})
