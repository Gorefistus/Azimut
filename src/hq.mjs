import { t, locale } from './i18n.mjs'
import { outcomeOf } from './outcomes.mjs'
import { locations } from './geo.mjs'
import { routeLength } from './report.mjs'
import { supplies, remainingKit } from './supplies.mjs'

// Some tasks identify the destination for a lock or stash without an exact pin.
export function questMaps(q) {
  const maps = new Set(q.objectives.flatMap((o) => (o.complete ? [] : o.points.map((p) => p.map))))
  const kit = remainingKit(q)
  if (kit && !kit.collector) {
    for (const n of kit.needs) if (n.map) maps.add(n.map)
    for (const k of kit.keys) maps.add(k.map)
  }
  return maps
}

export function recommendations(quests, hidden) {
  const ranks = new Map()
  for (const q of quests) {
    if (q.status !== 'active') continue
    for (const map of questMaps(q)) {
      if (!locations[map]) continue
      if (!ranks.has(map)) ranks.set(map, { map, titles: [], items: [], keys: [], skipped: [] })
      ranks.get(map).titles.push(q.title)
    }
  }
  const { items, keys, skipped } = supplies(quests, false, hidden)
  for (const item of items) ranks.get(item.map)?.items.push(item)
  for (const key of keys) ranks.get(key.map)?.keys.push(key)
  for (const row of skipped) ranks.get(row.map)?.skipped.push(row)
  const hasKit = (r) => Number(!!(r.items.length || r.keys.length || r.skipped.length))
  return [...ranks.values()].sort(
    (a, b) =>
      b.titles.length - a.titles.length ||
      hasKit(b) - hasKit(a) ||
      locations[a.map].title.localeCompare(locations[b.map].title, locale),
  )
}

export const periods = {
  today: t('Сегодня', 'Today'),
  week: t('7 дней', '7 days'),
  all: t('Всё время', 'All time'),
}
export function dashboard(history, logs, manual, mode, period, midnight) {
  const first = new Date(midnight)
  if (period === 'week') first.setDate(first.getDate() - 6)
  const since = period === 'all' ? 0 : first.getTime()
  const indexed = new Map()
  for (const r of [...logs, ...history]) {
    if (
      r.Mode !== mode ||
      r.EstimatedEnd ||
      r.End <= r.Start ||
      !(r.End - r.Start < 10800000) ||
      r.Start < since
    )
      continue
    indexed.set(r.Start, r)
  }
  const runs = [...indexed.values()].sort((a, b) => b.Start - a.Start)
  let survived = 0,
    known = 0,
    duration = 0,
    length = 0,
    routes = 0
  const byMap = new Map()
  for (const r of runs) {
    const outcome = outcomeOf(r, manual[r.Start])
    if (['Survived', 'Killed', 'Left', 'Runner', 'MissingInAction'].includes(outcome)) known++
    if (outcome === 'Survived') survived++
    duration += r.End - r.Start
    if (!r.Points?.length || !locations[r.Map]) continue
    if (r.Points.length > 1) {
      length += routeLength(r.Points)
      routes++
    }
    if (!byMap.has(r.Map)) byMap.set(r.Map, { visits: [], deaths: [] })
    const data = byMap.get(r.Map)
    for (const point of r.Points) data.visits.push(point)
    if (outcome === 'Killed') data.deaths.push(r.Points.at(-1))
  }
  return { runs, byMap, duration, length, routes, survived, known }
}

// Accumulate smooth radial kernels on a bounded world-space grid.
// The layer scales and pans with the map without recalculating on zoom.
export function density(points, location) {
  if (!points.length) return null
  const [[south, west], [north, east]] = location.bounds
  const span = Math.max(north - south, east - west)
  const radius = Math.min(48, Math.max(7, span * 0.05))
  const step = Math.max(span / 900, radius / 24)
  const left = west - radius,
    top = north + radius
  const width = Math.ceil((east - west + radius * 2) / step)
  const height = Math.ceil((north - south + radius * 2) / step)
  const values = new Float32Array(width * height)
  const r = radius / step
  let peak = 0
  for (const { X, Z } of points) {
    const x = (X - left) / step,
      y = (top - Z) / step
    for (let i = Math.max(0, Math.floor(y - r)); i < Math.min(height, y + r); i++) {
      for (let j = Math.max(0, Math.floor(x - r)); j < Math.min(width, x + r); j++) {
        const w = 1 - ((x - j) ** 2 + (y - i) ** 2) / (r * r)
        if (w <= 0) continue
        const n = i * width + j
        values[n] += w * w
        peak = Math.max(peak, values[n])
      }
    }
  }
  if (!peak) return null
  const pixels = new Uint8ClampedArray(width * height * 4)
  const colors = [
    [30, 161, 182],
    [54, 227, 182],
    [252, 225, 91],
    [255, 134, 40],
    [255, 58, 50],
  ]
  for (let n = 0; n < values.length; n++) {
    if (!values[n]) continue
    const f = Math.sqrt(values[n] / peak) * 4,
      k = Math.min(3, Math.floor(f))
    for (let c = 0; c < 3; c++)
      pixels[4 * n + c] = colors[k][c] + (colors[k + 1][c] - colors[k][c]) * (f - k)
    pixels[n * 4 + 3] = Math.min(230, f * 165)
  }
  return {
    width,
    height,
    pixels,
    bounds: [
      [top - height * step, left],
      [top, left + width * step],
    ],
  }
}
