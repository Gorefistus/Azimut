import React, { useEffect, useRef, useState } from 'react'
import { BookOpen, ChevronDown, RefreshCw } from 'lucide-react'
import { locale, t } from './i18n.mjs'
import { modes } from './journal.mjs'
import { bundledDate, builtIn, decodeCatalog } from './quest-locale.mjs'
import { catalogUpdates, modeIDs } from './catalog-updates.mjs'
import './catalog-settings.css'

const date = (ms) =>
  new Date(ms).toLocaleString(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

export function useCatalogs(app, mode, raid, automatic) {
  const [records, setRecords] = useState({})
  const [loaded, setLoaded] = useState(false)
  const current = useRef()
  const controller = useRef()
  current.current = { mode, raid, automatic }
  const available = !!app?.CachedQuestCatalog
  useEffect(() => {
    if (!available) return
    const service = catalogUpdates(app, decodeCatalog, (key, change) => {
      setRecords((all) => ({ ...all, [key]: { ...all[key], ...change } }))
    })
    controller.current = service
    service.load().then(() => setLoaded(true))
    return () => service.close()
  }, [app, available])
  const check = (manual = false) =>
    controller.current?.check(
      current.current.mode,
      manual,
      () => !current.current.raid && (manual || current.current.automatic),
    )
  useEffect(() => {
    if (!loaded || !automatic || raid) return
    // Allow the initial EFT log replay to establish the current profile first.
    const initial = setTimeout(() => check(), 3000)
    const timer = setInterval(() => check(), 5 * 60 * 1000)
    return () => {
      clearTimeout(initial)
      clearInterval(timer)
    }
  }, [loaded, automatic, raid])
  const data = records[mode]?.data || builtIn(mode)
  return { data, records, available, loaded, check }
}

export function CatalogSettings({ catalogs, mode, automatic, setAutomatic, raid }) {
  const { records, available, loaded, check } = catalogs
  const busy = modeIDs.some((id) => records[id]?.status === 'fetching')
  return (
    <details className="catalogSettings">
      <summary>
        <BookOpen size={16} />
        {t('Базы заданий', 'Quest catalogs')}
        <ChevronDown size={16} />
      </summary>
      {modeIDs.map((id) => {
        const { data, at, status } = records[id] || {}
        return (
          <div className="catalogRow" key={id} data-mode={id} aria-current={mode === id}>
            <b>
              {modes[id]}
              <span>{(data || builtIn(id)).catalog.length}</span>
            </b>
            <small>
              {at
                ? t('Проверено', 'Checked') + ' · ' + date(at)
                : t('Встроенная база', 'Bundled') +
                  ' · ' +
                  new Date(bundledDate + 'T12:00:00').toLocaleDateString(locale)}
            </small>
            {status === 'fetching' && <small role="status">{t('Загрузка…', 'Downloading…')}</small>}
            {status === 'failed' && (
              <small role="alert">
                {t(
                  'Ошибка обновления. Сохранена текущая база.',
                  'Update failed. Kept the current catalog.',
                )}
              </small>
            )}
            {status === 'invalid' && (
              <small role="alert">
                {t(
                  'Не удалось прочитать кеш. Используется встроенная база.',
                  'Cache unreadable. Using the bundled catalog.',
                )}
              </small>
            )}
          </div>
        )
      })}
      {available && (
        <>
          <label>
            <input
              type="checkbox"
              checked={automatic}
              onChange={(e) => setAutomatic(e.target.checked)}
            />
            {t('Обновлять раз в сутки с tarkov.dev', 'Update daily from tarkov.dev')}
          </label>
          <button
            type="button"
            className="action secondary"
            onClick={() => check(true)}
            disabled={busy || raid || !loaded}
          >
            <RefreshCw size={14} />
            {busy
              ? t('Обновление…', 'Updating…')
              : raid
                ? t('Доступно после рейда', 'Available after the raid')
                : t('Обновить все базы', 'Update all catalogs')}
          </button>
        </>
      )}
    </details>
  )
}
