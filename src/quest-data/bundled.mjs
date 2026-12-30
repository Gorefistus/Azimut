import snapshots from './snapshots.json' with { type: 'json' }
import { transform } from './transform.mjs'

export const bundledDate = snapshots.date

// The generator compares complete, independent snapshots. Null records remove
// regular-only quests, even if their IDs appear in an older player's journal.
export function bundledRaw(mode) {
  const patch = mode === 'Pve' || mode === 'PvpSeason' ? snapshots[mode] : {}
  function section(key) {
    const result = { ...snapshots.Regular[key] }
    for (const [id, value] of Object.entries(patch?.[key] || {})) {
      if (value === null) delete result[id]
      else result[id] = value
    }
    return result
  }
  return {
    tasks: { tasks: section('tasks'), questItems: section('questItems') },
    ru: section('ru'),
    en: section('en'),
  }
}

const cache = new Map()
export function bundled(mode, lang) {
  const key = mode + ':' + lang
  if (!cache.has(key)) cache.set(key, transform(bundledRaw(mode), lang))
  return cache.get(key)
}
