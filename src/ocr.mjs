import { classify, accept } from '../experiments/ocr/live.mjs'

// The original preferences stored "off" in place of the capture mode.
export function ocrPreferences(value) {
  return {
    enabled: value?.enabled !== false && value?.mode !== 'off',
    mode: value?.mode === 'window' ? 'window' : 'visible',
    language: ['ru-RU', 'en-US'].includes(value?.language) ? value.language : 'auto',
  }
}

// The combat page supplies totals, not additional kills. Reconcile at display
// time so old reports benefit too and late table rows replace the gaps.
export function killList(data) {
  const entries = data.entries ?? []
  const counts = { pmc: 0, scav: 0, boss: 0 }
  for (const entry of entries) {
    if (entry.faction === 'SCAV') counts.scav++
    else if (entry.faction === 'BOSS') counts.boss++
    else if (entry.faction === 'USEC' || entry.faction === 'BEAR') counts.pmc++
  }
  const missing = []
  let total = entries.length
  for (const key of Object.keys(counts)) {
    const value = data.combat?.[key] ?? data[key]
    if (!Number.isInteger(value) || value <= counts[key]) continue
    const count = value - counts[key]
    missing.push({ key, count })
    total += count
  }
  return { entries, missing, total }
}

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
