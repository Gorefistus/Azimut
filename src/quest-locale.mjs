import { lang } from './i18n.mjs'
import { bundled } from './quest-data/bundled.mjs'
import { transform } from './quest-data/transform.mjs'
export { bundledDate } from './quest-data/bundled.mjs'

export function builtIn(mode) {
  return bundled(mode, lang)
}

// Keep the default for callers with no selected profile (including previews).
export const { catalog, kit } = builtIn('Regular')

export function decodeCatalog(snapshot, mode) {
  if (
    snapshot?.Mode !== mode ||
    !Number.isSafeInteger(snapshot.UpdatedAt) ||
    snapshot.UpdatedAt <= 0
  )
    throw new Error('Invalid catalog metadata')
  const raw = {
    tasks: JSON.parse(snapshot.Tasks),
    ru: JSON.parse(snapshot.Ru),
    en: JSON.parse(snapshot.En),
  }
  // A truncated list or a translation file for the wrong content must not
  // replace a working cache. Allow isolated missing translations upstream.
  const quests = Object.values(raw.tasks.tasks)
  if (quests.length < builtIn(mode).catalog.length / 2) throw new Error('Incomplete quest catalog')
  const keys = quests.flatMap((q) => [q.name, ...q.objectives.map((o) => o.description)])
  for (const words of [raw.ru, raw.en]) {
    if (
      keys.filter((k) => typeof words[k] === 'string' && words[k].trim()).length <
      0.9 * keys.length
    )
      throw new Error('Incomplete quest translations')
  }
  return transform(raw, lang)
}
