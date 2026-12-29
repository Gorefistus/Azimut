// Read the Windows display language before the first localized module is evaluated.
async function start() {
  const app = window.go?.main?.App
  try {
    window.azimutSystemLanguage = await app?.SystemLanguage?.()
  } catch {
    /* Use the browser locale if the host does not expose a language. */
  }
  const { lang, t } = await import('./i18n.mjs')
  document.documentElement.lang = lang
  document.title = t('Азимут — карта рейда', 'Azimut — Raid map')
  app?.ApplyLanguage?.(lang)
  await import('./main.jsx')
}
start()
