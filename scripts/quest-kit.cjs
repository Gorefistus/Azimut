// Same regular snapshot as quests.cjs. Item names are in the "data"
// object of regular/items_ru, or locally cached contiguous byte ranges.
const fs = require('node:fs')
const { tasks, questItems } = require('../.work/tasks-full.json')
const ru = require('../.work/tasks_ru-full.json')
const maps = require('../.work/allmaps.json')
const locations = require('../src/locations.json')
const aliases = {
  'ground-zero-21': 'ground-zero',
  'ground-zero-tutorial': 'ground-zero',
  'night-factory': 'factory',
}
const itemNames = {}
if (fs.existsSync('.work/items_ru-full.json')) {
  const locale = require('../.work/items_ru-full.json')
  for (const [k, v] of Object.entries(locale.data || locale))
    if (k.endsWith(' Name')) itemNames[k.slice(0, -5)] = v
} else {
  const pieces = []
  for (let i = 0; fs.existsSync('.work/keys' + i + '.bin'); i++)
    pieces.push(fs.readFileSync('.work/keys' + i + '.bin'))
  const data = Buffer.concat(pieces).toString()
  for (const m of data.matchAll(/"([a-f0-9]{24}) Name":("(?:[^"\\]|\\.)*")/g))
    itemNames[m[1]] = JSON.parse(m[2])
}
const item = (id) => {
  const text = itemNames[id] || ru[questItems[id]?.name]
  if (!text || text.includes('�')) throw new Error('Missing item ' + id)
  return text
}
const kit = {}
const mapIDs = new Map(maps.map((m) => [m.id, aliases[m.normalizedName] || m.normalizedName]))
const mapsFor = (o) => [
  ...new Set((o.maps || []).map((id) => mapIDs.get(id)).filter((id) => locations[id])),
]
for (const t of Object.values(tasks)) {
  const keys = [],
    needs = []
  function add(o, ids, kind, count = 1) {
    if (!ids?.length) return
    const choices = [...new Set(ids)].sort()
    const destinations = mapsFor(o)
    if (kind !== 'give' && destinations.length !== 1) throw new Error('Ambiguous destination ' + o.id)
    const title = choices.length > 2 ? ru[o.description] : choices.map(item).join(' / ')
    const code = choices.length > 120 ? o.id : choices.join('+')
    needs.push({
      code,
      title,
      options:
        choices.length > 2 && choices.length <= 120
          ? choices.map(item).sort((a, b) => a.localeCompare(b, 'ru'))
          : undefined,
      kind,
      map: destinations[0],
      count,
      fir: o.foundInRaid || undefined,
    })
  }
  for (const o of t.objectives) {
    for (const g of o.requiredKeys || []) {
      const byMap = new Map()
      for (const m of maps.filter((m) => o.maps.includes(m.id))) {
        const map = aliases[m.normalizedName] || m.normalizedName
        if (!locations[map] || byMap.has(map)) continue
        const locks = g.map((id) => ({
          id,
          title: item(id),
          points: m.locks.filter((l) => l.key === id).map((l) => l.position),
        }))
        if (locks.some((l) => l.points.length))
          byMap.set(map, { map, locks, optional: o.optional || undefined })
      }
      if (!byMap.size) throw new Error('Missing map for lock ' + o.id)
      keys.push(...byMap.values())
    }
    if (o.optional) continue
    switch (o.type) {
      case 'plantQuestItem':
        // A pickup in the same location isn't part of the pre-raid loadout.
        if (
          !t.objectives.some(
            (a) =>
              a.type === 'findQuestItem' &&
              a.questItem === o.questItem &&
              mapsFor(a).includes(mapsFor(o)[0]),
          )
        )
          add(o, [o.questItem], 'plant', o.count)
        break
      case 'giveItem':
        if (t.normalizedName === 'collector') add(o, o.items, 'give', o.count)
        break
      case 'plantItem':
        add(o, o.items, 'plant', o.count)
        break
      case 'mark':
        add(o, [o.markerItem], 'mark', o.count)
        break
      case 'useItem':
        add(o, o.useAny, 'use', o.count)
        break
    }
  }
  if (keys.length || needs.length || t.kappaRequired)
    kit[t.id] = {
      kappa: t.kappaRequired || undefined,
      collector: t.normalizedName === 'collector' || undefined,
      level: t.kappaRequired ? t.minPlayerLevel : undefined,
      keys,
      needs,
    }
}
fs.writeFileSync(
  'src/quest-kit.json',
  '{\n' +
    Object.entries(kit)
      .map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v))
      .join(',\n') +
    '\n}\n',
)
const all = Object.values(kit)
console.log(
  'Kappa',
  all.filter((t) => t.kappa).length,
  'key groups',
  all.flatMap((t) => t.keys).length,
  'needs',
  all.flatMap((t) => t.needs).length,
)
