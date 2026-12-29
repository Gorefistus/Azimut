import base from './locations.json' with { type: 'json' }
import names from './map-en.json' with { type: 'json' }
import { localizePoints } from './map-locale.mjs'
import { lang } from './i18n.mjs'
export const locations =
  lang === 'ru'
    ? base
    : Object.fromEntries(
        Object.entries(base).map(([id, map]) => [
          id,
          { ...map, title: names.maps[id], labels: localizePoints(map.labels, id) },
        ]),
      )
export function level({ x, y, z }, location = locations.customs) {
  const layers = location.layers
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i]
    for (const {
      height: [low, high],
      bounds: rects,
    } of l.extents) {
      if (y < low || y >= high) continue
      if (
        !rects?.length ||
        rects.some(
          ([[a, b], [c, d]]) =>
            x >= Math.min(a, c) && x <= Math.max(a, c) && z >= Math.min(b, d) && z <= Math.max(b, d),
        )
      )
        return l.n
    }
  }
  return location.base
}
export function fits({ x, z }, location = locations.customs) {
  const [[south, west], [north, east]] = location.bounds
  const margin = location.id === 'customs' ? 33 : 5
  return (
    Number.isFinite(x) &&
    Number.isFinite(z) &&
    x >= west - 5 &&
    x <= east + 5 &&
    z >= south - margin &&
    z <= north + 5
  )
}
export function floorName(n, location) {
  return n === 0 && location.id !== 'icebreaker' ? '−1' : String(n)
}
export const latlng = (p) => [p.z, p.x]
export function normal(s) {
  return s
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/зб|zb/g, 'zb')
    .replace(/[«»\s-]+/g, '')
}
export function cluster(points, scale, spacing = 28) {
  const bins = new Map()
  for (const p of points) {
    const k = [Math.round((p.x * scale) / spacing), Math.round((p.z * scale) / spacing)].join(',')
    if (!bins.has(k)) bins.set(k, [])
    bins.get(k).push(p)
  }
  return [...bins.values()]
}
