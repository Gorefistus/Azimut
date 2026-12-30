import React, { useEffect, useState } from 'react'
import { Activity, Check, ChevronDown, Copy } from 'lucide-react'
import { t, locale } from './i18n.mjs'
import { locations } from './geo.mjs'
import './diagnostics.css'

const access = {
  missing: t('Папка не найдена. Проверь путь ниже.', 'Folder missing. Check the path below.'),
  error: t(
    'Ошибка чтения. Проверь путь и доступ к файлам.',
    'Read failed. Check the folder and file access.',
  ),
  denied: t(
    'Windows отказала в доступе. Проверь права на чтение.',
    'Windows denied access. Check read permissions.',
  ),
  waiting: t(
    'В папке сессии нет доступного лога application. Проверь папку Logs.',
    'No readable application log in this session. Check the Logs folder.',
  ),
}
const outcomes = {
  saved: t('Точка записана в маршрут.', 'Point saved to the route.'),
  unsaved: t(
    'Точка получена, но запись истории не удалась.',
    'Point received, but history could not be saved.',
  ),
  recovered: t(
    'Точка восстановлена после чтения старта рейда.',
    'Point recovered when the raid start was read.',
  ),
  duplicate: t('Такая точка уже есть в маршруте.', 'Point already in the route.'),
  oldFile: t(
    'Время изменения PNG слишком старое для текущей проверки. Сделай новый снимок в EFT.',
    'The PNG modification time is too old for this check. Take a new screenshot in EFT.',
  ),
  before: t(
    'Снимок пропущен. Время файла раньше начала рейда.',
    'Skipped. The file predates the raid start.',
  ),
  unknown: t('Снимок пропущен. Локация не распознана.', 'Skipped. Map not recognized.'),
  noRaid: t(
    'PNG с координатами пропущен. В момент снимка активный рейд не определён.',
    'Skipped a PNG with coordinates. No raid was detected at the time.',
  ),
  unverified: t(
    'Для старта нужен свежий снимок EFT. Проверь время в имени PNG и часы Windows.',
    'Take a fresh EFT screenshot to start tracking. Check the PNG timestamp and Windows clock.',
  ),
  outside: t(
    'Снимок не подтвердил старт. Координаты нулевые или за границами карты из лога.',
    'The PNG could not confirm a start. Its coordinates are zero or outside the logged map.',
  ),
  manual: t(
    'Координаты переданы на карту без записи маршрута. Рейд по логам не определён.',
    'Sent to the map without a route. No raid detected from logs.',
  ),
  filename: t(
    'В имени PNG нет координат EFT. Используй клавишу снимка самой игры.',
    'No EFT coordinates in the PNG filename. Use the in-game screenshot key.',
  ),
  coordinates: t(
    'Не удалось разобрать координаты или направление из имени PNG.',
    'Invalid coordinates or heading in the PNG filename.',
  ),
  unreadable: t(
    'Windows не дала прочитать данные файла PNG.',
    'Could not read PNG file information.',
  ),
}
const clock = new Intl.DateTimeFormat(locale, {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})
const time = (at) => (at ? clock.format(at) : '—')
const marker = (key) => ({ timeout: t('Лимит 3 ч', '3 h timeout'), ocr: 'OCR' })[key] || key
const mapName = (id) => locations[id]?.title || t('Не распознана', 'Unknown')
const pair = 'GameSpawned + GameStarting'
const provisional = (d) => d.StartSource === pair && !d.ConfirmedBy && !d.End
const sourceName = (key) =>
  key === 'EFT PNG' ? t('Снимок EFT (PNG)', 'EFT screenshot (PNG)') : key || '—'

function raidHint(d) {
  if (access[d.LogState]) return access[d.LogState]
  if (!d.Checked) return t('Ожидание проверки логов…', 'Waiting for the log check…')
  if (d.LoadExpired)
    return t(
      'С загрузки карты прошло больше 20 минут. Для старта по снимку нужна свежая запись о карте.',
      'The map entry is over 20 minutes old. Screenshot recovery needs a recent map entry.',
    )
  if (d.Pending === 'unknown')
    return t(
      'Карта в логе не распознана. Старт по снимку недоступен.',
      'Unknown map in the log. Screenshot recovery is unavailable.',
    )
  if (d.StartingAt)
    return t(
      'Персонаж загружается. Ждём подтверждения старта. Если ты уже в рейде, сделай снимок в EFT.',
      'Character loading. Waiting for confirmation. If you are in the raid, take an EFT screenshot.',
    )
  if (provisional(d))
    return t(
      'Предварительный старт. Автоснимки на паузе до подтверждения. Сделай снимок в EFT.',
      'Provisional start. Automatic screenshots are paused until confirmed. Take an EFT screenshot.',
    )
  if (d.BadStart)
    return t(
      'Найден GameStarted, но дата или время не читаются.',
      'GameStarted found, but its timestamp could not be read.',
    )
  if (d.Pending)
    return t(
      'Карта загружается. Если ты уже в рейде, сделай снимок в EFT.',
      'Map loading. If you are in the raid, take an EFT screenshot.',
    )
  if (!d.Start)
    return t(
      'Старт рейда не найден. Если ты уже в рейде, проверь, куда EFT пишет свежий лог.',
      'No raid start detected. If in a raid, check which Logs folder EFT is updating.',
    )
  if (d.EndReason === 'timeout')
    return t(
      'Со старта прошло больше 3 часов. Проверь время Windows и папку логов.',
      'Over 3 hours since raid start. Check the Windows clock and Logs folder.',
    )
  if (d.EndReason === 'ocr')
    return t(
      'OCR распознал экран итогов. Отслеживание рейда завершено.',
      'OCR detected a results screen. Raid tracking ended.',
    )
  if (d.End)
    return t('Рейд завершён. Ждём следующий рейд.', 'Raid ended. Waiting for the next raid.')
  if (d.Start > d.Checked + 5000)
    return t(
      'Время старта в будущем. Проверь часы и часовой пояс Windows.',
      'Start time is in the future. Check the Windows clock and time zone.',
    )
  if (d.Map === 'unknown')
    return t('Старт найден, но карта не распознана.', 'Start detected, but the map is unknown.')
  return t('Рейд распознан', 'Raid detected')
}

function Reading({ label, children }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function Details({ d, folder, version, outsideAt }) {
  const [copied, setCopied] = useState('')
  const cloud = /[\\/]OneDrive(?:[\\/]| - )/i.test(folder || '')
  const hint = raidHint(d)
  const live =
    d.LogState === 'ready' &&
    !!d.Start &&
    !d.End &&
    !d.Pending &&
    !provisional(d) &&
    !d.BadStart &&
    d.Map !== 'unknown' &&
    d.Start <= d.Checked + 5000
  const outside = outsideAt && outsideAt === d.PNGAt
  const png =
    outcomes[d.PNGResult] ||
    (d.LatestFile && d.LatestFile < d.Since
      ? t(
          'Последний PNG старше запуска отслеживания. Сделай новый снимок EFT.',
          'Newest PNG predates tracking. Take a new EFT screenshot.',
        )
      : t(
          'Новых PNG пока нет. Сделай снимок в EFT и проверь выбранную папку.',
          'No new PNG yet. Take an EFT screenshot and check the selected folder.',
        ))
  const mismatch = outside
    ? t(
        'Координаты за пределами выбранной карты. Проверь локацию.',
        'Coordinates outside the selected map. Check the location.',
      )
    : ''
  const mode = d.Watching
    ? t('События и проверка каждые 2 с', 'Events and a scan every 2 s')
    : t('Только проверка каждые 2 с', 'Scan only, every 2 s')
  const error = access[d.FolderState]
  const healthy = !error && !outside && ['saved', 'recovered', 'duplicate'].includes(d.PNGResult)
  useEffect(() => {
    if (!copied) return
    const timeout = setTimeout(() => setCopied(''), 2400)
    return () => clearTimeout(timeout)
  }, [copied])
  async function copy() {
    // Explicit allowlist. Never copy full paths, filenames, coordinates or raw logs.
    const report = [
      'Azimut ' + version,
      'Logs · ' + d.LogState + ' · ' + time(d.Checked),
      'application.log · ' + time(d.LogModified),
      'Start · ' + time(d.Start) + ' · ' + (d.StartSource || '—') + ' · ' + (d.Map || '—'),
      d.ConfirmedBy && 'Confirmed by · ' + d.ConfirmedBy,
      d.Pending && 'Loading · ' + d.Pending,
      d.StartingAt && 'Pending · ' + pair + ' · ' + time(d.StartingAt),
      'End · ' + time(d.End) + ' · ' + (d.EndReason || '—'),
      hint,
      'Screenshots · ' +
        (d.FolderState || '—') +
        ' · ' +
        time(d.Scanned) +
        (cloud ? ' · OneDrive' : ''),
      !error && mode,
      'PNG · ' + time(d.PNGAt) + ' · ' + (d.PNGResult || '—'),
      'Latest file · ' + time(d.LatestFile),
      'Route · ' + time(d.LastPoint),
      error,
      png,
      mismatch,
    ]
      .filter(Boolean)
      .join('\n')
    try {
      if (window.runtime?.ClipboardSetText) await window.runtime.ClipboardSetText(report)
      else await navigator.clipboard.writeText(report)
      setCopied('ok')
    } catch {
      setCopied('failed')
    }
  }
  return (
    <>
      <section>
        <h4>
          {t('Лог рейда', 'Raid log')}
          <span>
            {t('Проверка', 'Checked')} · {time(d.Checked)}
          </span>
        </h4>
        <p className={live ? 'good' : 'notice'}>{hint}</p>
        {d.LogFile && <code>{d.LogFile}</code>}
        <dl>
          <Reading label={t('Изменён', 'Modified')}>{time(d.LogModified)}</Reading>
          <Reading label={t('Старт рейда', 'Raid start')}>{time(d.Start)}</Reading>
          <Reading label={t('Источник', 'Detected by')}>{sourceName(d.StartSource)}</Reading>
          {d.ConfirmedBy && (
            <Reading label={t('Подтверждение', 'Confirmed by')}>
              {sourceName(d.ConfirmedBy)}
            </Reading>
          )}
          {d.Map && <Reading label={t('Карта', 'Map')}>{mapName(d.Map)}</Reading>}
          {!!d.End && (
            <Reading label={t('Конец рейда', 'Raid end')}>
              {time(d.End)}
              <br />
              {marker(d.EndReason)}
            </Reading>
          )}
          {d.Pending && <Reading label={t('Загрузка', 'Loading')}>{mapName(d.Pending)}</Reading>}
          {!!d.StartingAt && <Reading label={time(d.StartingAt)}>{pair}</Reading>}
        </dl>
      </section>
      <section>
        <h4>
          {t('Снимки EFT', 'EFT screenshots')}
          <span>
            {t('Проверка', 'Checked')} · {time(d.Scanned)}
          </span>
        </h4>
        <p className={error ? 'notice' : ''}>{error || mode}</p>
        <dl>
          <Reading label={t('Обнаружен PNG', 'Detected PNG')}>{time(d.PNGAt)}</Reading>
          <Reading label={t('Последний в папке', 'Latest in folder')}>{time(d.LatestFile)}</Reading>
          <Reading label={t('Точка маршрута', 'Route point')}>{time(d.LastPoint)}</Reading>
        </dl>
        <p className={healthy ? 'good' : 'notice'}>
          {png} {mismatch}
        </p>
        {cloud &&
          (!d.PNGAt || error || d.PNGResult === 'oldFile' || d.PNGResult === 'unreadable') && (
            <p>
              {t(
                'Путь ведёт в OneDrive. Проверь, в какой папке «Документы» появился новый PNG.',
                'Path is in OneDrive. Check which Documents folder received the new PNG.',
              )}
            </p>
          )}
      </section>
      <button type="button" className="action secondary" onClick={copy}>
        {copied === 'ok' ? <Check size={14} /> : <Copy size={14} />}
        {copied === 'ok'
          ? t('Скопировано', 'Copied')
          : t('Скопировать диагностику', 'Copy diagnostics')}
      </button>
      <p>
        {copied === 'failed'
          ? t('Буфер обмена недоступен.', 'Clipboard unavailable.')
          : t('Без путей, координат и текста логов.', 'Excludes paths, coordinates and raw logs.')}
      </p>
    </>
  )
}

export function Diagnostics({ app, ...props }) {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState(null)
  useEffect(() => {
    if (!open) return
    let closed = false,
      timer
    async function check() {
      try {
        const snapshot = await app.Diagnostics()
        if (!closed) setData(snapshot)
      } catch {
        if (!closed) setData(null)
      }
      if (!closed) timer = setTimeout(check, 1000)
    }
    check()
    return () => {
      closed = true
      clearTimeout(timer)
    }
  }, [open, app])
  return (
    <details className="diagnostics" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <Activity size={16} />
        {t('Диагностика', 'Diagnostics')}
        <ChevronDown size={16} />
      </summary>
      {open &&
        (data ? (
          <Details d={data} {...props} />
        ) : (
          <p>{t('Ожидание данных…', 'Waiting for data…')}</p>
        ))}
    </details>
  )
}
