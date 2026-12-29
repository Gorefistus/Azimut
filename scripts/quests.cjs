// Inputs are the "data" fields from json.tarkov.dev/regular/{tasks,tasks_ru,maps}.
const fs = require('node:fs')
const { tasks } = require('../.work/tasks-full.json')
const ru = require('../.work/tasks_ru-full.json')
const maps = require('../.work/allmaps.json')
const locations = require('../src/locations.json')
const aliases = {
  'ground-zero-21': 'ground-zero',
  'ground-zero-tutorial': 'ground-zero',
  'night-factory': 'factory',
}
const mapByID = new Map(maps.map((m) => [m.id, m]))
const canonical = (id) => {
  const key = mapByID.get(id)?.normalizedName
  return aliases[key] || key
}
const catalog = Object.values(tasks)
  .map((t) => {
    const objectives = t.objectives.map((o) => {
      const points = []
      function put(id, p) {
        const map = canonical(id)
        if (!locations[map] || !p || !Number.isFinite(p.x + p.y + p.z) || (!p.x && !p.z)) return
        const [[s, w], [n, e]] = locations[map].bounds
        if (p.x < w - 20 || p.x > e + 20 || p.z < s - 33 || p.z > n + 20) return
        if (points.some((q) => q.map === map && Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) < 0.25))
          return
        points.push({ map, x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2) })
      }
      for (const z of o.zones || []) put(z.map, z.position)
      for (const x of o.possibleLocations || []) for (const p of x.positions) put(x.map, p)
      if (o.exitName)
        for (const m of o.maps || [])
          for (const e of mapByID.get(m)?.extracts || []) if (e.name === o.exitName) put(m, e.position)
      const hint =
        (o.optional ? 'По желанию · ' : '') +
        ru[o.description] +
        (o.possibleLocations?.length ? ' · Возможное место' : '')
      return { hint, points }
    })
    return { id: t.id, title: ru[t.name], objectives }
  })
  .sort((a, b) => a.title.localeCompare(b.title, 'ru'))
fs.writeFileSync('src/quests.json', '[\n' + catalog.map((q) => JSON.stringify(q)).join(',\n') + '\n]\n')
console.log(
  catalog.length,
  'quests,',
  catalog.filter((q) => q.objectives.some((o) => o.points.length)).length,
  'mapped,',
  catalog.flatMap((q) => q.objectives.flatMap((o) => o.points)).length,
  'points',
)
