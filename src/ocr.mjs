import { classify, accept } from '../experiments/ocr/live.mjs'

// A frame belongs to the raid that requested it, including during the
// post-raid screens. Late replies must never move markers to the next map.
export function liveReader() {
  let raid = 0
  let exits
  const sent = new Map()
  return (start, at, frame) => {
    if (!start || start < raid || at < start) return null
    if (start !== raid) {
      sent.clear()
      exits = null
      raid = start
    }
    const entry = classify(frame)
    if (!entry) return null
    const result = entry.result
    const signature = JSON.stringify(result)
    if (result.type === 'exits') {
      if (!accept(exits, entry, at)) return null
      exits = { result, time: at }
    } else if (result.type === 'kills' && !result.recognized) return null
    if (sent.get(result.type) === signature) return null
    sent.set(result.type, signature)
    return { start, observedAt: at, ...result }
  }
}

export function shownExits(snapshot, raid, map, side, archive) {
  if (
    !raid ||
    archive ||
    raid.Start !== snapshot?.start ||
    raid.Map !== map ||
    (raid.Side && raid.Side !== side)
  )
    return null
  return snapshot
}

export function combatTotals(runs) {
  const sums = {}
  let raids = 0
  for (const { OCR } of runs) {
    if (!OCR) continue
    let any = false
    for (const key of ['pmc', 'scav', 'boss', 'headshots', 'hits', 'ammoUsed', 'xp']) {
      if (!Number.isFinite(OCR[key])) continue
      sums[key] = (sums[key] || 0) + OCR[key]
      any = true
    }
    if (any) raids++
  }
  return { raids, sums }
}
