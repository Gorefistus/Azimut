import React, { useEffect, useState } from 'react'
import { ScanLine, Crosshair, Check } from 'lucide-react'
import { t, locale } from './i18n.mjs'
import { liveReader, combatTotals, killList } from './ocr.mjs'
import './ocr.css'

const descriptions = {
  idle: t('Ожидание рейда', 'Waiting for a raid'),
  off: t('Распознавание выключено', 'Recognition off'),
  live: t('Читаю экран EFT', 'Reading EFT'),
  starting: t('Подключение к игре', 'Connecting to the game'),
  waiting: t('Ожидание игры', 'Waiting for EFT'),
  minimized: t('Игра свёрнута', 'Game minimized'),
  inactive: t('Пауза · вернись в EFT', 'Paused · switch back to EFT'),
  obscured: t('Окно игры перекрыто', 'Game window covered'),
  protected: t('Захват недоступен', 'Capture unavailable'),
  'no-frame': t('Ожидание кадра', 'Waiting for a frame'),
  missing: t('Не удалось запустить встроенный модуль OCR', 'Could not start the built-in OCR helper'),
  error: t(
    'Не удалось прочитать экран. Проверь язык OCR в Windows.',
    'Check the Windows OCR language pack.',
  ),
}

export function useOCR(app, runtime, preferences, onRaid) {
  const [snapshot, setSnapshot] = useState(null)
  const [state, setState] = useState('idle')
  const { language } = preferences
  const mode = preferences.enabled ? preferences.mode : 'off'
  useEffect(() => {
    if (!app?.ConfigureOCR) return
    const read = liveReader()
    setSnapshot(null)
    const off = [
      runtime.EventsOn('ocrState', setState),
      runtime.EventsOn('ocrRaid', onRaid),
      runtime.EventsOn('ocrFrame', (start, at, json) => {
        if (mode === 'off') return
        try {
          const result = read(start, at, JSON.parse(json))
          if (!result) return
          if (result.type === 'exits') setSnapshot(result)
          else
            app
              .SubmitOCR(result)
              .then((ok) => {
                if (!ok) setState('error')
              })
              .catch(() => setState('error'))
        } catch {
          setState('error')
        }
      }),
    ]
    app.ConfigureOCR(mode, language).catch(() => setState('error'))
    return () => off.forEach((fn) => fn())
  }, [app, runtime, mode, language])
  return {
    snapshot: mode === 'off' ? null : snapshot,
    state,
    description: descriptions[mode === 'off' ? 'off' : state] || descriptions.error,
  }
}

export function OCRSettings({ value, change, status }) {
  return (
    <section className="ocrSettings">
      <button
        type="button"
        className="row"
        role="switch"
        aria-checked={value.enabled}
        onClick={() => change({ ...value, enabled: !value.enabled })}
      >
        <ScanLine size={16} /> {t('Распознавание EFT', 'EFT recognition')} · OCR
        <i className={value.enabled ? 'checked' : ''}>
          {value.enabled && <Check size={14} strokeWidth={3} />}
        </i>
      </button>
      {value.enabled && (
        <>
          <label>
            {t('Захват', 'Capture')}
            <select value={value.mode} onChange={(e) => change({ ...value, mode: e.target.value })}>
              <option value="visible">
                {t('Без рамки · игра в фокусе', 'Borderless · EFT focused')}
              </option>
              <option value="window">
                {t('В фоне · с рамкой Windows', 'Background · Windows border')}
              </option>
            </select>
          </label>
          <label>
            {t('Язык EFT', 'EFT language')}
            <select
              value={value.language}
              onChange={(e) => change({ ...value, language: e.target.value })}
            >
              <option value="auto">{t('Из настроек EFT', 'From EFT settings')}</option>
              <option value="ru-RU">Русский</option>
              <option value="en-US">English</option>
            </select>
          </label>
          <span className={'ocrInfo ' + status.state}>{status.description}</span>
          <p>
            {t(
              'В рейде открой список выходов. После рейда покажи итог, убийства и статистику. Азимут сохраняет результаты локально, кадры не записывает.',
              'Show the extraction list during the raid, then the outcome, kill list and statistics. Azimut saves the results locally and discards the frames.',
            )}
          </p>
          {value.mode === 'visible' && (
            <p>
              {t(
                'Переключение на другое окно приостанавливает захват.',
                'Switching away from EFT pauses capture.',
              )}
            </p>
          )}
        </>
      )}
      <hr />
    </section>
  )
}

const fields = {
  pmc: t('ЧВК', 'PMCs'),
  scav: t('Дикие', 'Scavs'),
  boss: t('Боссы', 'Bosses'),
  headshots: t('В голову', 'Headshots'),
  hits: t('Попадания', 'Hits'),
  fatalHits: t('Смертельные', 'Fatal hits'),
  ammoUsed: t('Патроны', 'Ammo used'),
  xp: t('Опыт', 'XP'),
  bodyPartsLost: t('Потеряно частей тела', 'Body parts lost'),
  standing: t('Репутация', 'Standing'),
  leastDamaged: t('Меньше всего урона', 'Least damaged'),
}
function Measures({ data }) {
  return (
    <div className="ocrMeasures">
      {Object.entries(fields).map(
        ([key, title]) =>
          data[key] != null && (
            <span key={key}>
              {title} <strong>{data[key].toLocaleString(locale)}</strong>
            </span>
          ),
      )}
    </div>
  )
}

export function CombatReport({ data }) {
  if (!data || (!Object.keys(fields).some((key) => data[key] != null) && !data.entries?.length))
    return null
  const { entries, missing, total } = killList(data)
  return (
    <section className="combatReport">
      <div className="ocrHeading">
        <Crosshair size={16} />
        {t('Бой', 'Combat')} · OCR
        {missing.length > 0 ? (
          <small>{t('Часть убийств из статистики', 'Includes kills from statistics')}</small>
        ) : (
          data.incomplete && <small>{t('Список неполный', 'Partial list')}</small>
        )}
      </div>
      <Measures data={data} />
      {!!total && (
        <details>
          <summary>
            {t('Список убийств', 'Kill list')} · {total}
          </summary>
          {entries.map((e) => (
            <div key={e.number} className="ocrEntry">
              <span>#{e.number}</span>
              <b>
                {e.faction === 'SCAV'
                  ? t('Дикий', 'Scav')
                  : e.faction === 'BOSS'
                    ? t('Босс', 'Boss')
                    : e.faction}
              </b>
              <span>{e.weapon || '—'}</span>
            </div>
          ))}
          {missing.map(({ key, count }) => (
            <div className="ocrEntry ocrFromStats" key={key}>
              <span>×{count}</span>
              <b>
                {count === 1 && key === 'scav'
                  ? t('Дикий', 'Scav')
                  : count === 1 && key === 'boss'
                    ? t('Босс', 'Boss')
                    : count === 1 && key === 'pmc'
                      ? t('ЧВК', 'PMC')
                      : fields[key]}
              </b>
              <span>{t('Из боевой статистики', 'From combat statistics')}</span>
            </div>
          ))}
        </details>
      )}
    </section>
  )
}

export function CombatTotals({ runs }) {
  const { raids, sums } = combatTotals(runs)
  if (!raids) return null
  return (
    <div className="ocrTotals">
      <div className="ocrHeading">
        <Crosshair size={16} />
        {t('Бой', 'Combat')} · OCR
        <small>
          {t('Рейдов с данными', 'Raids with data')} · {raids} / {runs.length}
        </small>
      </div>
      <Measures data={sums} />
    </div>
  )
}
