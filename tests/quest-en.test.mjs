import test from 'node:test'
import assert from 'node:assert/strict'
import { bundled, bundledRaw } from '../src/quest-data/bundled.mjs'
import { transform } from '../src/quest-data/transform.mjs'

const { catalog: ru, kit } = bundled('Regular', 'ru')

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
  const optional = quests.flatMap((q) => q.objectives).filter((o) => o.optional)
  assert.ok(optional.length)
  for (const o of optional) assert.match(o.hint, /^Optional · /)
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

test('all three catalogs use stable objective IDs for both languages, gear and keys', () => {
  const contents = new Set()
  for (const mode of ['Regular', 'Pve', 'PvpSeason']) {
    const data = bundled(mode, 'en')
    const original = bundled(mode, 'ru')
    const source = bundledRaw(mode)
    const titles = new Map(original.catalog.map((q) => [q.id, q]))
    assert.ok(titles.size > 200)
    contents.add([...titles.keys()].sort().join(','))
    assert.equal(titles.size, data.catalog.length)
    for (const q of data.catalog) {
      english(q.title)
      const base = titles.get(q.id)
      const objectives = new Map(q.objectives.map((o) => [o.id, o]))
      assert.equal(objectives.size, q.objectives.length)
      for (const [i, o] of q.objectives.entries()) {
        english(o.hint)
        const upstream = source.tasks.tasks[q.id].objectives[i]
        assert.equal(o.id, upstream.id)
        assert.equal(o.count, upstream.count ?? 1)
        assert.deepEqual({ ...o, hint: undefined }, { ...base.objectives[i], hint: undefined })
      }
      const entry = data.kit[q.id]
      if (!entry) continue
      for (const group of entry.keys) {
        assert.ok(objectives.has(group.objectiveId))
        for (const lock of group.locks) english(lock.title)
      }
      for (const need of entry.needs) {
        assert.equal(need.count, objectives.get(need.objectiveId).count)
        english(need.title)
        need.options?.forEach(english)
      }
    }
  }
  assert.equal(contents.size, 3)
})

test('new keys without lock positions survive a refresh and duplicate objective IDs fail', () => {
  const raw = structuredClone(bundledRaw('Regular'))
  const watch = raw.tasks.tasks['5936da9e86f7742d65037edf']
  const o = watch.objectives.find((o) => o.requiredKeys?.length)
  const key = 'ffffffffffffffffffffffff'
  o.requiredKeys = [[key]]
  const entry = transform(raw, 'en').kit[watch.id]
  const group = entry.keys.find((g) => g.objectiveId === o.id)
  assert.equal(group.map, 'customs')
  assert.equal(group.locks[0].id, key)
  assert.deepEqual(group.locks[0].points, [])
  watch.objectives.push(o)
  assert.throws(() => transform(raw, 'en'), /objective ID/)
})
