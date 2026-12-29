import { t } from './i18n.mjs'
export const outcomes = {
  Survived: t('Выжил', 'Survived'),
  Killed: t('Погиб', 'Killed'),
  Runner: t('Пробежка', 'Run-through'),
  MissingInAction: t('Пропал без вести', 'Missing in action'),
  Left: t('Покинул рейд', 'Left raid'),
  Transit: t('Переход', 'Transit'),
  Disconnected: t('Обрыв связи', 'Disconnected'),
}
export const defaultLabel = t('По умолчанию', 'Default')
export function validDefault(value) {
  return value === '' || Object.hasOwn(outcomes, value) ? value : 'Killed'
}

// Capture the preference once, on raidEnd, separate from manual corrections.
// A later log result must always take precedence over a guess.
export function recordDefault(saved, run, preference) {
  if (
    !Number.isFinite(run.Start) ||
    run.Start <= 0 ||
    Object.hasOwn(outcomes, run.Outcome) ||
    Object.hasOwn(saved, run.Start)
  )
    return saved
  return { ...saved, [run.Start]: validDefault(preference) }
}

export function resolveRaids(routes, logs, defaults) {
  const logged = new Map()
  for (const r of [...routes, ...logs])
    if (Object.hasOwn(outcomes, r.Outcome)) logged.set(r.Start, r.Outcome)
  const resolve = (run) => {
    const confirmed = logged.get(run.Start) || (Object.hasOwn(outcomes, run.Outcome) ? run.Outcome : '')
    const fallback = defaults[run.Start]
    return {
      ...run,
      Outcome: confirmed,
      DefaultOutcome: !confirmed && Object.hasOwn(outcomes, fallback) ? fallback : '',
    }
  }
  return { history: routes.map(resolve), logRaids: logs.map(resolve), resolve }
}
export const outcomeOf = (run, manual) => manual || run.Outcome || run.DefaultOutcome || ''
