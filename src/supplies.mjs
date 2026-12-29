import { kit } from './quest-locale.mjs'
import { locale, t } from './i18n.mjs'
export const details = (id) => kit[id]
export const actions = {
  give: t('Передать', 'Hand over'),
  plant: t('Заложить', 'Stash'),
  mark: t('Пометить', 'Mark'),
  use: t('Использовать', 'Use'),
}
export function supplies(quests, collector = false) {
  const groups = new Map(),
    keys = new Map()
  for (const q of quests) {
    const entry = kit[q.id]
    if (!entry || (collector ? !entry.collector : entry.collector || q.status !== 'active'))
      continue
    // Keep repeated placements on the same map together. A marker packed
    // for one destination must not check off a different raid.
    const local = new Map()
    for (const n of entry.needs) {
      if (!collector && !['plant', 'mark', 'use'].includes(n.kind)) continue
      const code = n.code + (n.fir ? ':fir' : '')
      const id = (n.map || 'collector') + ':' + code
      if (!local.has(id)) local.set(id, { ...n, id, code, count: 0, kinds: new Set() })
      const need = local.get(id)
      need.kinds.add(n.kind)
      need.count += n.count
    }
    for (const n of local.values()) {
      if (!groups.has(n.id)) groups.set(n.id, { ...n, parts: [], count: 0 })
      const g = groups.get(n.id)
      const count = n.count
      const multiMap = entry.needs.some((other) => other.code === n.code && other.map !== n.map)
      g.parts.push({
        id: q.id + ':' + (multiMap ? n.id : n.code),
        quest: q.title,
        count,
        action: [...n.kinds]
          .map((k) => actions[k])
          .join(t(' и ', ' and '))
          .toLowerCase(),
      })
      g.count += count
    }
    for (const group of entry.keys) {
      const id =
        'key:' +
        group.map +
        ':' +
        group.locks
          .map((k) => k.id)
          .sort()
          .join('+')
      if (!keys.has(id)) keys.set(id, { ...group, id, titles: [] })
      const row = keys.get(id)
      if (!row.titles.includes(q.title)) row.titles.push(q.title)
      if (!group.optional) row.optional = false
    }
  }
  const items = [...groups.values()].sort((a, b) => a.title.localeCompare(b.title, locale))
  return { items, keys: [...keys.values()] }
}
export const collected = (row, marks) =>
  row.parts.reduce((n, p) => n + Math.min(p.count, marks[p.id] || 0), 0)
export function adjustItems(row, count) {
  let left = Math.max(0, Math.min(row.count, count))
  const changes = {}
  for (const part of row.parts) {
    changes[part.id] = Math.min(left, part.count)
    left -= changes[part.id]
  }
  return changes
}

// Trigger once per objective on entry, rearm only after leaving the wider area.
export function proximity(targets, pos, inside, radius) {
  const closest = new Map()
  for (const p of targets) {
    const distance = Math.hypot(p.x - pos.x, p.z - pos.z, p.y - pos.y)
    const id = p.id + '|' + p.hint
    if (distance <= radius + 20 && (!closest.has(id) || closest.get(id).distance > distance))
      closest.set(id, { ...p, distance })
  }
  const next = new Set(),
    alerts = []
  for (const [id, p] of closest) {
    if (inside.has(id)) next.add(id)
    else if (p.distance <= radius) {
      next.add(id)
      alerts.push(p)
    }
  }
  return { inside: next, alerts: alerts.sort((a, b) => a.distance - b.distance) }
}
