import { lang, locale } from './i18n.mjs'
import original from './quests.json' with { type: 'json' }
import equipment from './quest-kit.json' with { type: 'json' }
import en from './quest-en.json' with { type: 'json' }

function englishQuest(q) {
  const [title, ...hints] = en.quests[q.id]
  return {
    ...q,
    title,
    objectives: q.objectives.map((o, index) => ({ ...o, hint: hints[index] })),
  }
}

function englishKit(entry) {
  return {
    ...entry,
    keys: entry.keys.map((group) => ({
      ...group,
      locks: group.locks.map((lock) => ({ ...lock, title: en.names[lock.id] })),
    })),
    needs: entry.needs.map((need) => {
      // The Russian list of options is alphabetized independently of the IDs.
      const names = need.code.split('+').map((id) => en.names[id])
      if (!need.options) return { ...need, title: names.join(' / ') }
      return {
        ...need,
        title: en.alternatives[need.title],
        options: names.sort((a, b) => a.localeCompare(b, locale)),
      }
    }),
  }
}

export const catalog =
  lang === 'ru'
    ? original
    : original.map(englishQuest).sort((a, b) => a.title.localeCompare(b.title, locale))
export const kit =
  lang === 'ru'
    ? equipment
    : Object.fromEntries(Object.entries(equipment).map(([id, entry]) => [id, englishKit(entry)]))
