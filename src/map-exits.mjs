import names from './map-en.json' with { type: 'json' }

const sourceTitle = (p) => p.exitTitle ?? p.title
const pinId = (p) => [sourceTitle(p), p.x, p.y, p.z].join('|')
const normalize = (s) => s?.trim().toLowerCase().replaceAll('ё', 'е')

// Work only with the current map and role. Some extracts are present in
// both shared and role-specific data at exactly the same coordinates.
export function matchRaidExits(points, side, snapshot) {
  if (!snapshot?.exits?.length) return null
  const exits = new Map()
  for (const p of points) {
    if (p.type !== 'exit' || (p.side !== side && p.side !== 'shared')) continue
    if (p.side === side || !exits.has(pinId(p))) exits.set(pinId(p), p)
  }
  const visible = [...exits.values()]
  const rows = []
  const matches = new Map()
  for (const entry of snapshot.exits) {
    const text = entry.text?.trim() ?? ''
    // A translated label can be ambiguous globally but unique on this map.
    // Never use a partial or fuzzy match to invent a location.
    const candidates = visible.filter((p) => {
      if (entry.title) return sourceTitle(p) === entry.title
      return (
        text &&
        [sourceTitle(p), names.exit[sourceTitle(p)], p.title].some(
          (name) => normalize(name) === normalize(text),
        )
      )
    })
    if (candidates.length !== 1) {
      rows.push({ text, state: 'unknown' })
      continue
    }
    const point = candidates[0]
    const id = pinId(point)
    if (!matches.has(id)) {
      const row = { point, text: point.title, state: entry.inferred ? 'possible' : 'listed' }
      matches.set(id, row)
      rows.push(row)
    } else if (!entry.inferred) matches.get(id).state = 'listed'
  }
  const listed = rows.filter((row) => row.state === 'listed').length
  return {
    rows,
    listed,
    transits: [...new Set(snapshot.transits?.filter(Boolean))],
    state(p) {
      if (p.type !== 'exit' || (p.side !== side && p.side !== 'shared')) return undefined
      return matches.get(pinId(p))?.state ?? (listed ? 'unlisted' : undefined)
    },
  }
}
