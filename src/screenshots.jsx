import React, { useState } from 'react'
import { AlertTriangle, Check, Keyboard, Trash2 } from 'lucide-react'
import { t } from './i18n.mjs'
import './screenshots.css'

export function InsertInterval({ value, save }) {
  const [min, setMin] = useState(String(value.Min))
  const [max, setMax] = useState(String(value.Max))
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const valid = [min, max].every((v) => /^\d+$/.test(v) && +v >= 5 && +v <= 10800)
  const changed = +min !== value.Min || +max !== value.Max
  const error = !valid
    ? t('Введи целые секунды от 5 до 10 800.', 'Enter whole seconds from 5 to 10,800.')
    : +min > +max
      ? t('Минимум больше максимума.', 'Minimum exceeds maximum.')
      : ''
  async function submit(event) {
    event.preventDefault()
    if (error || saving || !changed) return
    setSaving(true)
    setFailed(false)
    try {
      await save(+min, +max)
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }
  return (
    <form className="insertInterval" onSubmit={submit} noValidate>
      <strong>{t('Интервал между снимками', 'Screenshot interval')}</strong>
      <div>
        <label>
          {t('Мин., с', 'Min, s')}
          <input
            type="number"
            step="1"
            min="5"
            max="10800"
            value={min}
            disabled={saving}
            onChange={(e) => setMin(e.target.value)}
          />
        </label>
        <label>
          {t('Макс., с', 'Max, s')}
          <input
            type="number"
            step="1"
            min="5"
            max="10800"
            value={max}
            disabled={saving}
            onChange={(e) => setMax(e.target.value)}
          />
        </label>
        <button type="submit" disabled={saving || !!error || !changed}>
          {t('Сохранить', 'Save')}
        </button>
      </div>
      {error || failed ? (
        <p role="alert" className="insertWarning">
          {error || t('Не удалось сохранить.', 'Could not save interval.')}
        </p>
      ) : (
        <p>
          {t(
            'От 5 с. Одинаковые значения задают постоянный интервал.',
            'Minimum 5 s. Set both values equal for a fixed interval.',
          )}
        </p>
      )}
    </form>
  )
}

export function printWarning(binding) {
  const text = t(
    'Print Screen может открыть «Ножницы» Windows вместо снимка EFT.',
    'Print Screen may open Windows Snipping Tool instead of taking an EFT screenshot.',
  )
  const alternative = binding?.Preferred
  if (alternative && !alternative.includes('Print Screen'))
    return text + ' ' + t('Используй ', 'Use ') + alternative + '.'
  return (
    text +
    ' ' +
    t(
      'Назначь другую клавишу в EFT или отключи перехват в настройках клавиатуры Windows.',
      'Bind another key in EFT or turn off the Print Screen shortcut in Windows keyboard settings.',
    )
  )
}

export function BindingInfo({ binding }) {
  const keys = binding?.Keys || []
  return (
    <section className="shotBinding">
      <b>
        <Keyboard size={16} /> {t('Снимок в EFT', 'EFT screenshot')}
      </b>
      {keys.length > 0 ? (
        <div>
          {keys.map((key) => (
            <kbd key={key} className={key === binding.Preferred ? 'preferred' : ''}>
              {key}
            </kbd>
          ))}
        </div>
      ) : (
        <p>
          {!binding?.Known
            ? t(
                'Не удалось прочитать Control.ini. Проверь клавишу снимка в управлении EFT.',
                'Could not read Control.ini. Check the screenshot binding in EFT controls.',
              )
            : t(
                'Клавиша не назначена. Назначь её в управлении EFT.',
                'No key assigned. Set a screenshot key in EFT controls.',
              )}
        </p>
      )}
      {binding?.PrintScreen && (
        <p className="printWarning" role="status">
          <AlertTriangle size={15} />
          <span>{printWarning(binding)}</span>
        </p>
      )}
    </section>
  )
}

export function CleanupSettings({ mode, save }) {
  const [confirm, setConfirm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  async function apply(next) {
    setConfirm(false)
    setFailed(false)
    setSaving(true)
    try {
      await save(next)
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }
  const choices = [
    ['on', 'cleanup', t('Снимки в корзину после записи', 'Recycle screenshots after saving')],
    ['delete', 'permanent', t('Удалять безвозвратно', 'Delete screenshots permanently')],
  ]
  return (
    <section className="shotCleanup">
      <b>{t('После записи точки', 'After saving a point')}</b>
      {choices.map(([value, style, label]) => (
        <button
          type="button"
          className={'row ' + style}
          key={value}
          role="switch"
          aria-checked={mode === value}
          disabled={mode === null || saving}
          onClick={() => {
            if (value === 'delete' && mode !== 'delete') {
              setConfirm(!confirm)
              return
            }
            apply(mode === value ? 'off' : value)
          }}
        >
          {label}
          <i className={mode === value ? 'checked' : ''}>
            {mode === value && <Check size={14} strokeWidth={3} />}
          </i>
        </button>
      ))}
      {confirm && (
        <div
          className="deleteConfirm"
          role="group"
          aria-label={t('Подтверждение удаления', 'Confirm permanent deletion')}
        >
          <strong>
            <Trash2 size={15} />
            {t('Удалять снимки без корзины?', 'Bypass the Recycle Bin?')}
          </strong>
          <p>
            {t(
              'Новые снимки рейда нельзя будет восстановить из корзины. Уже сохранённые файлы останутся на месте.',
              'New raid screenshots cannot be restored from the Recycle Bin. Existing files will stay in place.',
            )}
          </p>
          <div>
            <button onClick={() => setConfirm(false)}>{t('Отмена', 'Cancel')}</button>
            <button onClick={() => apply('delete')}>
              {t('Включить удаление', 'Enable deletion')}
            </button>
          </div>
        </div>
      )}
      {failed && (
        <p role="alert">
          {t('Не удалось сохранить настройку снимков.', 'Could not save screenshot settings.')}
        </p>
      )}
      <p className={mode === 'delete' ? 'danger' : ''}>
        {mode === 'delete'
          ? t(
              'Без корзины. Удаление необратимо.',
              'Bypasses the Recycle Bin. This cannot be undone.',
            )
          : mode === 'off'
            ? t('Снимки остаются в папке EFT.', 'Screenshots stay in the EFT folder.')
            : null}
      </p>
      <p>
        {t(
          'Очистка касается только новых снимков текущего рейда после сохранения точки в историю. Старые файлы и ручной импорт не затрагиваются.',
          'Cleanup only applies to new screenshots from the current raid after the point is saved to history. Older files and manual imports are untouched.',
        )}
      </p>
    </section>
  )
}
