import { kit } from './quest-locale.mjs'
import { locale, t } from './i18n.mjs'
export const details = (id) => kit[id]
export const actions = {
  give: t('Передать', 'Hand over'),
  plant: t('Заложить', 'Stash'),
  mark: t('Пометить', 'Mark'),
  use: t('Использовать', 'Use'),
}

// Keep the full kit to derive packing IDs, even when only one destination
// remains. Collector's checklist is independent of in-raid objectives.
export function remainingKit(q) {
  const entry = q.kit
  if (!entry || entry.collector) return entry
  const done = new Map(q.objectives.filter((o) => o.progress > 0).map((o) => [o.id, o]))
  if (!done.size) return entry
  const needs = entry.needs.flatMap((n) => {
    const o = done.get(n.objectiveId)
    if (!o) return [n]
    return o.complete || o.progress >= n.count ? [] : [{ ...n, count: n.count - o.progress }]
  })
  return { ...entry, needs, keys: entry.keys.filter((k) => !done.get(k.objectiveId)?.complete) }
}

const itemCode = (n) => n.code + (n.fir ? ':fir' : '')
function packingKey(q, n) {
  const multiMap = q.kit.needs.some(
    (other) => itemCode(other) === itemCode(n) && other.map !== n.map,
  )
  return q.id + ':' + (multiMap ? n.map + ':' : '') + itemCode(n)
}

// Consume from this quest first, then from the same item on this map.
// Undoing a mark restores the requirement without assuming the item was repacked.
export function consumedPacking(q, objectiveId, value, marks, quests = [q]) {
  const changes = {}
  const objective = q?.objectives.find((o) => o.id === objectiveId)
  if (!objective || !q.kit || q.kit.collector || q.status !== 'active') return changes
  const delta = Math.min(value, objective.count) - objective.progress
  if (delta <= 0) return changes
  const affected = remainingKit(q).needs.filter((n) => n.objectiveId === objectiveId)
  if (!affected.length) return changes
  const { items } = supplies(quests)
  for (const n of affected) {
    const row = items.find((item) => item.id === n.map + ':' + itemCode(n))
    if (!row) continue
    const id = packingKey(q, n)
    const parts = [...row.parts].sort((a, b) => Number(b.id === id) - Number(a.id === id))
    let remaining = Math.min(delta, n.count)
    for (const part of parts) {
      const packed = Math.min(part.count, changes[part.id] ?? marks[part.id] ?? 0)
      if (packed > 0) {
        const used = Math.min(remaining, packed)
        changes[part.id] = packed - used
        remaining -= used
        if (!remaining) break
      }
    }
  }
  return changes
}

// Prefer a unit that hasn't been packed. A key (including its alternatives)
// is one requirement even when it opens a door for several quests.
export function toHide(row, marks, all) {
  if (all || row.locks || row.count === 1) return row
  const part = row.parts.findLast((p) => (marks[p.id] || 0) < p.count) || row.parts.at(-1)
  return { ...row, count: 1, parts: [{ ...part, count: 1 }] }
}

// Keep quantities per quest and map so new quests can request the same gear.
export function updateHidden(hidden, rows, hide) {
  const next = { ...hidden }
  for (const row of rows) {
    for (const ref of row.refs || []) {
      if (hide) next[ref] = true
      else delete next[ref]
    }
    for (const { ref, count } of row.parts || []) {
      if (hide) next[ref] = (next[ref] || 0) + count
      else delete next[ref]
    }
  }
  return next
}

export function supplies(quests, collector = false, hidden = {}) {
  const groups = new Map(),
    keys = new Map(),
    skipped = new Map()
  for (const q of quests) {
    if (!q.kit || (collector ? !q.kit.collector : q.kit.collector || q.status !== 'active'))
      continue
    const entry = remainingKit(q)
    // Keep repeated placements on the same map together. A marker packed
    // for one destination must not check off a different raid.
    const local = new Map()
    for (const n of entry.needs) {
      if (!collector && !['plant', 'mark', 'use'].includes(n.kind)) continue
      const code = itemCode(n)
      const id = (n.map || 'collector') + ':' + code
      if (!local.has(id))
        local.set(id, { ...n, id, packedId: packingKey(q, n), count: 0, kinds: new Set() })
      const need = local.get(id)
      need.kinds.add(n.kind)
      need.count += n.count
    }
    for (const n of local.values()) {
      const ref = q.id + ':' + n.id
      // Earlier versions stored true for a fully hidden row.
      const saved = collector ? 0 : hidden[ref]
      const omitted = saved === true ? n.count : Math.min(n.count, saved || 0)
      const action = [...n.kinds]
        .map((k) => actions[k])
        .join(t(' и ', ' and '))
        .toLowerCase()
      const add = (target, count) => {
        if (!count) return
        if (!target.has(n.id)) target.set(n.id, { ...n, parts: [], count: 0 })
        const g = target.get(n.id)
        g.parts.push({ id: n.packedId, ref, quest: q.title, count, action })
        g.count += count
      }
      add(groups, n.count - omitted)
      add(skipped, omitted)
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
      const ref = q.id + ':' + id
      const target = !collector && hidden[ref] ? skipped : keys
      if (!target.has(id)) target.set(id, { ...group, id, titles: [], refs: [] })
      const row = target.get(id)
      if (!row.refs.includes(ref)) row.refs.push(ref)
      if (!row.titles.includes(q.title)) row.titles.push(q.title)
      if (!group.optional) row.optional = false
    }
  }
  const items = [...groups.values()].sort((a, b) => a.title.localeCompare(b.title, locale))
  return { items, keys: [...keys.values()], skipped: [...skipped.values()] }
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
    const id = p.id + '|' + (p.objectiveId || p.hint)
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
