// node scripts/quest-data.mjs <snapshot folder> <YYYY-MM-DD>
// Save the full JSON responses from https://json.tarkov.dev/{mode}/{endpoint}
// as <folder>/{regular,pve,pvp-season}/{tasks,tasks_ru,tasks_en}.json and
// <folder>/regular/{maps,items_ru,items_en}.json. The script also accepts
// the corresponding data sections directly.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'

const [, , folder, date] = process.argv
assert(folder && /^\d{4}-\d{2}-\d{2}$/.test(date), 'Expected <snapshot folder> <YYYY-MM-DD>')
const load = (mode, endpoint) => {
  const json = JSON.parse(readFileSync(join(folder, mode, endpoint + '.json'), 'utf8'))
  return json.data || json
}
const save = (name, value) =>
  writeFileSync(new URL('../src/quest-data/' + name, import.meta.url), JSON.stringify(value) + '\n')
const rawMaps = load('regular', 'maps')
const maps = Object.values(rawMaps.maps || rawMaps).map(
  ({ id, normalizedName, extracts, locks }) => ({
    id,
    normalizedName,
    extracts: extracts.map(({ name, position }) => ({ name, position })),
    locks: locks.map(({ key, position }) => ({ key, position })),
  }),
)
const ru = load('regular', 'items_ru')
const en = load('regular', 'items_en')
const items = {}
for (const key of Object.keys(en).sort()) {
  if (!/^[a-f0-9]{24} Name$/.test(key)) continue
  items[key.slice(0, -5)] = [ru[key], en[key]]
}
assert(maps.length >= 13 && Object.keys(items).length > 1000)
save('reference.json', { maps, items })
const { transform } = await import('../src/quest-data/transform.mjs')

// Keep exactly the fields required to rebuild the catalog. Running both
// inputs through the same transformer below catches dropped dependencies.
function compact({ tasks, ru, en }) {
  const result = { tasks: {}, questItems: {}, ru: {}, en: {} }
  function localize(key) {
    if (ru[key]) result.ru[key] = ru[key]
    if (en[key]) result.en[key] = en[key]
    return key
  }
  for (const [id, item] of Object.entries(tasks.questItems || {}))
    result.questItems[id] = { name: localize(item.name) }
  for (const t of Object.values(tasks.tasks)) {
    result.tasks[t.id] = {
      id: t.id,
      name: localize(t.name),
      normalizedName: t.normalizedName === 'collector' ? 'collector' : undefined,
      kappaRequired: t.kappaRequired || undefined,
      minPlayerLevel: t.kappaRequired ? t.minPlayerLevel : undefined,
      objectives: t.objectives.map((o) => ({
        id: o.id,
        description: localize(o.description),
        type: o.type,
        optional: o.optional || undefined,
        count: o.count === 1 ? undefined : o.count,
        zones: o.zones?.length
          ? o.zones.map(({ map, position }) => ({ map, position }))
          : undefined,
        possibleLocations: o.possibleLocations?.length ? o.possibleLocations : undefined,
        exitName: o.exitName || undefined,
        maps: o.maps?.length ? o.maps : undefined,
        requiredKeys: o.requiredKeys?.length ? o.requiredKeys : undefined,
        questItem: o.questItem,
        markerItem: o.markerItem,
        useAny: o.useAny,
        items: o.type === 'plantItem' || t.normalizedName === 'collector' ? o.items : undefined,
        foundInRaid: o.foundInRaid || undefined,
      })),
    }
  }
  return JSON.parse(JSON.stringify(result))
}

function delta(base, snapshot) {
  const patch = {}
  for (const section of Object.keys(snapshot)) {
    patch[section] = {}
    for (const key of new Set([...Object.keys(base[section]), ...Object.keys(snapshot[section])])) {
      const current = snapshot[section][key]
      if (JSON.stringify(base[section][key]) !== JSON.stringify(current))
        patch[section][key] = current ?? null
    }
  }
  return patch
}

const snapshots = { date }
for (const [profile, mode] of Object.entries({
  Regular: 'regular',
  Pve: 'pve',
  PvpSeason: 'pvp-season',
})) {
  const raw = { tasks: load(mode, 'tasks'), ru: load(mode, 'tasks_ru'), en: load(mode, 'tasks_en') }
  const slim = compact(raw)
  const { tasks, questItems, ru, en } = slim
  for (const lang of ['ru', 'en']) {
    const full = transform(raw, lang)
    assert.deepEqual(transform({ tasks: { tasks, questItems }, ru, en }, lang), full)
    if (lang === 'en')
      console.log(
        mode,
        full.catalog.length,
        'quests,',
        Object.values(full.kit).filter((t) => t.kappa).length,
        'Kappa',
      )
  }
  snapshots[profile] = profile === 'Regular' ? slim : delta(snapshots.Regular, slim)
}
save('snapshots.json', snapshots)
