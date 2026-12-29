import React, { useEffect, useRef, useState } from 'react'
import { Download, RefreshCw, X } from 'lucide-react'
import { t } from './i18n.mjs'
import './update.css'

const interval = 6 * 60 * 60 * 1000
const checkKey = 'azimut-update-checks'
export function useUpdates(app) {
  const [version, setVersion] = useState('')
  const [tag, setTag] = useState('')
  const [status, setStatus] = useState('')
  const [dismissed, dismiss] = useState('')
  const [automatic, setAutomatic] = useState(() => localStorage.getItem(checkKey) !== 'off')
  const busy = useRef(false)
  const install = async () => {
    if (!tag || busy.current) return
    busy.current = true
    setStatus('installing')
    try {
      await app.InstallUpdate(tag)
      setStatus('restarting')
    } catch {
      setStatus('failed')
      busy.current = false
    }
  }
  async function check(manual = false) {
    if (!app || busy.current) return
    busy.current = true
    setStatus('checking')
    try {
      const latest = await app.CheckForUpdates()
      setTag(latest || '')
      if (manual) dismiss('')
      setStatus(latest ? 'available' : 'current')
    } catch {
      setStatus('offline')
    } finally {
      busy.current = false
    }
  }
  useEffect(() => {
    if (app?.Version)
      app
        .Version()
        .then(setVersion)
        .catch(() => {})
  }, [app])
  useEffect(() => {
    if (!version || !automatic) return
    check()
    const timer = setInterval(() => check(), interval)
    return () => clearInterval(timer)
  }, [version, automatic])
  function toggle() {
    localStorage.setItem(checkKey, automatic ? 'off' : 'on')
    setAutomatic(!automatic)
  }
  return {
    version,
    tag,
    status,
    automatic,
    toggle,
    check,
    install,
    dismiss,
    show: !!tag && dismissed !== tag,
  }
}

function UpdateAction({ update, raid }) {
  const { tag, status, install } = update
  const working = status === 'installing' || status === 'restarting'
  return (
    <>
      {status === 'failed' && (
        <p role="alert">
          {t(
            'Не удалось установить обновление. Проверь доступ к папке приложения и повтори попытку.',
            'Update failed. Check that the app folder is writable and try again.',
          )}
        </p>
      )}
      <button className="action" disabled={raid || working || status === 'checking'} onClick={install}>
        <Download size={15} />
        {raid
          ? t('Доступно после рейда', 'Available after the raid')
          : working
            ? status === 'installing'
              ? t('Загрузка и проверка…', 'Downloading and verifying…')
              : t('Перезапуск…', 'Restarting…')
            : t('Обновить и перезапустить', 'Update and restart') + ' · ' + tag}
      </button>
    </>
  )
}

export function UpdateSettings({ update, raid }) {
  const { version, status, tag, automatic, toggle, check } = update
  if (!version) return null
  return (
    <section className="updateSettings">
      <div>
        <b>Azimut {version}</b>
        <button
          onClick={() => check(true)}
          disabled={['checking', 'installing', 'restarting'].includes(status)}
        >
          <RefreshCw size={13} />
          {status === 'checking'
            ? t('Проверка…', 'Checking…')
            : t('Проверить обновления', 'Check for updates')}
        </button>
      </div>
      <label>
        <input type="checkbox" checked={automatic} onChange={toggle} />
        {t('Автопроверка на GitHub', 'Automatically check GitHub')}
      </label>
      {status === 'offline' && (
        <p>{t('Не удалось проверить GitHub Releases.', 'Could not check GitHub Releases.')}</p>
      )}
      {status === 'current' && <p>{t('Установлена последняя версия.', 'You’re up to date.')}</p>}
      {tag && <UpdateAction update={update} raid={raid} />}
      <hr />
    </section>
  )
}

export function UpdatePrompt({ update }) {
  if (!update.show) return null
  return (
    <aside className="updatePrompt surface" role="status">
      <div>
        <b>{t('Доступно обновление', 'Update available')}</b>
        <button
          title={t('Напомнить позже', 'Remind me later')}
          onClick={() => update.dismiss(update.tag)}
        >
          <X size={15} />
        </button>
      </div>
      <p>
        Azimut {update.version} → {update.tag} · GitHub Releases
      </p>
      <UpdateAction update={update} raid={false} />
    </aside>
  )
}
