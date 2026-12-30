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

export function resolveRaids(routes, logs, defaults, firstRun = 0) {
  // Keep the raid already in progress at first launch. An estimated end
  // after a crash cannot prove that the raid was still running.
  if (firstRun > 0) {
    const visible = (r) => r.Start >= firstRun || (!r.EstimatedEnd && r.End >= firstRun)
    routes = routes.filter(visible)
    logs = logs.filter(visible)
  }
  const logged = new Map()
  for (const r of [...routes, ...logs]) {
    if (Object.hasOwn(outcomes, r.Outcome) && (!logged.has(r.Start) || r.OutcomeSource !== 'ocr'))
      logged.set(r.Start, r)
  }
  const resolve = (run) => {
    const source = logged.get(run.Start) || run
    const confirmed = Object.hasOwn(outcomes, source.Outcome) ? source.Outcome : ''
    const fallback = defaults[run.Start]
    return {
      ...run,
      Outcome: confirmed,
      OutcomeSource: source.OutcomeSource,
      OCR: run.OCR || source.OCR,
      DefaultOutcome: !confirmed && Object.hasOwn(outcomes, fallback) ? fallback : '',
    }
  }
  return { history: routes.map(resolve), logRaids: logs.map(resolve), resolve }
}
export const outcomeOf = (run, manual) => manual || run.Outcome || run.DefaultOutcome || ''
