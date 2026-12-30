import locations from '../locations.json' with { type: 'json' }
import reference from './reference.json' with { type: 'json' }

const aliases = {
  'ground-zero-21': 'ground-zero',
  'ground-zero-tutorial': 'ground-zero',
  'night-factory': 'factory',
}
const mapData = new Map(reference.maps.map((m) => [m.id, m]))
function canonical(id) {
  const name = mapData.get(id)?.normalizedName
  const map = aliases[name] || name
  return Object.hasOwn(locations, map) ? map : undefined
}
const destinations = (o) => [...new Set((o.maps || []).map(canonical).filter(Boolean))]

function pointsFor(o) {
  const points = []
  function put(id, p) {
    const map = canonical(id)
    if (!map || !p || ![p.x, p.y, p.z].every(Number.isFinite) || (!p.x && !p.z)) return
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
      for (const e of mapData.get(m)?.extracts || []) if (e.name === o.exitName) put(m, e.position)
  return points
}

function keyGroups(o, item) {
  const keys = []
  for (const group of o.requiredKeys || []) {
    const groups = new Map()
    for (const m of reference.maps) {
      if (!o.maps?.includes(m.id)) continue
      const map = canonical(m.id)
      if (!map) continue
      const locks = group.map((id) => ({
        id,
        title: item(id),
        points: m.locks.filter((l) => l.key === id).map((l) => l.position),
      }))
      // Day/night and tutorial aliases may lack positions. Keep the key
      // visible even before the local map gets a corresponding lock.
      if (!groups.get(map)?.locks.some((l) => l.points.length))
        groups.set(map, { objectiveId: o.id, map, locks, optional: o.optional || undefined })
    }
    const candidates = [...groups.values()]
    const located = candidates.filter((g) => g.locks.some((l) => l.points.length))
    keys.push(...(located.length ? located : candidates))
  }
  return keys
}

function loadout(o, task, count, description, item, lang) {
  if (o.optional) return []
  const maps = destinations(o)
  let ids, kind
  switch (o.type) {
    case 'plantQuestItem':
      // Items picked up at the destination need no preparation.
      ids = [o.questItem]
      kind = 'plant'
      break
    case 'giveItem':
      if (task.normalizedName !== 'collector') return []
      ids = o.items
      kind = 'give'
      break
    case 'plantItem':
      ids = o.items
      kind = 'plant'
      break
    case 'mark':
      ids = [o.markerItem]
      kind = 'mark'
      break
    case 'useItem':
      ids = o.useAny
      kind = 'use'
      break
    default:
      return []
  }
  if (!ids?.length) return []
  const choices = [...new Set(ids)].sort()
  const options = choices.map(item)
  const need = {
    objectiveId: o.id,
    code: choices.length > 120 ? o.id : choices.join('+'),
    title: choices.length > 2 ? description : options.join(' / '),
    options:
      choices.length > 2 && choices.length <= 120
        ? options.sort((a, b) => a.localeCompare(b, lang))
        : undefined,
    kind,
    count,
    fir: o.foundInRaid || undefined,
  }
  if (kind === 'give') return [need]
  return maps
    .filter(
      (map) =>
        o.type !== 'plantQuestItem' ||
        !task.objectives.some(
          (a) =>
            a.type === 'findQuestItem' &&
            a.questItem === o.questItem &&
            destinations(a).includes(map),
        ),
    )
    .map((map) => ({ ...need, map }))
}

const identifier = /^[a-f0-9]{24}$/
const fallbackEn = { '673f5065cdfe082966842575': 'Complete the main objective as soon as possible' }

// Both offline snapshots and live responses contain the data sections from
// tasks, tasks_ru and tasks_en. Keep objective identity independent of language,
// display order, coordinate count and repeated descriptions.
export function transform({ tasks, ru, en }, lang) {
  const english = lang === 'en'
  const words = english ? en : ru
  const read = (key) => (Object.hasOwn(words, key) ? words[key]?.trim() : undefined)
  const item = (id) => {
    if (!identifier.test(id)) throw new Error('Invalid item ID')
    return (
      read(tasks.questItems?.[id]?.name || id + ' Name') ||
      reference.items[id]?.[english ? 1 : 0] ||
      (english ? 'Item · ' : 'Предмет · ') + id.slice(-8)
    )
  }
  const catalog = []
  const kit = {}
  for (const [id, task] of Object.entries(tasks.tasks)) {
    if (!identifier.test(id) || id !== task.id || !task.name || !Array.isArray(task.objectives))
      throw new Error('Invalid quest')
    const title = read(task.name) || (english ? 'Quest · ' : 'Задание · ') + id.slice(-8)
    const keys = [],
      needs = []
    const seen = new Set()
    const objectives = task.objectives.map((o) => {
      if (!identifier.test(o.id) || seen.has(o.id)) throw new Error('Invalid objective ID')
      seen.add(o.id)
      const count = o.count ?? 1
      if (!Number.isSafeInteger(count) || count < 1) throw new Error('Invalid objective count')
      const description =
        read(o.description) ||
        (english && fallbackEn[o.description]) ||
        (english ? 'Objective · ' : 'Цель · ') + o.id.slice(-8)
      const hint =
        (o.optional ? (english ? 'Optional · ' : 'По желанию · ') : '') +
        description +
        (o.possibleLocations?.length
          ? english
            ? ' · Possible location'
            : ' · Возможное место'
          : '')
      keys.push(...keyGroups(o, item))
      needs.push(...loadout(o, task, count, description, item, lang))
      return { id: o.id, count, optional: !!o.optional, hint, points: pointsFor(o) }
    })
    catalog.push({ id, title, objectives })
    if (keys.length || needs.length || task.kappaRequired || task.normalizedName === 'collector')
      kit[id] = {
        kappa: task.kappaRequired || undefined,
        collector: task.normalizedName === 'collector' || undefined,
        level: task.kappaRequired ? task.minPlayerLevel : undefined,
        keys,
        needs,
      }
  }
  if (!catalog.length) throw new Error('Empty quest catalog')
  catalog.sort((a, b) => a.title.localeCompare(b.title, lang) || a.id.localeCompare(b.id))
  return { catalog, kit }
}
