import { t } from './i18n.mjs'
import React, { useMemo, useState } from 'react'
import {
  Check,
  KeyRound,
  MapPin,
  Minus,
  Plus,
  Package,
  ShieldCheck,
  ListChecks,
  EyeOff,
  Undo2,
  ChevronDown,
} from 'lucide-react'
import { locations, normal } from './geo.mjs'
import { supplies, collected, adjustItems } from './supplies.mjs'
import './supplies.css'

export const hideHint = t(
  'ПКМ — скрыть одну штуку · Shift + ПКМ — скрыть весь остаток',
  'Right-click to hide one · Shift + right-click to hide the whole stack',
)
export const hideKeyHint = t('ПКМ — скрыть ключ', 'Right-click to hide this key')
const supplyName = (row) =>
  row.locks ? row.locks.map((k) => k.title).join(t(' или ', ' or ')) : row.title + ' ×' + row.count

export function HiddenSupplies({ rows, visibility, showMap = false }) {
  const [open, setOpen] = useState(false)
  const { recent, undo, restore } = visibility
  return (
    <div className="hiddenSupplies">
      <div>
        <button aria-expanded={open} onClick={() => setOpen(!open)}>
          <EyeOff size={14} />
          {t('Скрытые', 'Hidden')} · {rows.length}
          <ChevronDown size={13} />
        </button>
        {recent && rows.some((row) => row.id === recent.id) && (
          <button className="quickRestore" onClick={undo} title={supplyName(recent)}>
            <Undo2 size={14} />
            {t('Отменить', 'Undo')}
          </button>
        )}
        {open && rows.length > 1 && (
          <button onClick={() => restore(rows)}>{t('Вернуть все', 'Restore all')}</button>
        )}
      </div>
      {open &&
        rows.map((row) => (
          <button
            className="restoreSupply"
            key={row.id}
            onClick={() => restore([row])}
            title={(row.titles || row.parts.map((p) => p.quest)).join('\n')}
          >
            <span>
              {showMap && locations[row.map].title + ' · '}
              {supplyName(row)}
            </span>
            <Undo2 size={14} />
            {t('Вернуть', 'Restore')}
          </button>
        ))}
    </div>
  )
}
export function JournalTabs({ tab, setTab }) {
  return (
    <div className="kitTabs">
      {[
        ['journal', t('Журнал', 'Journal'), ListChecks],
        ['kappa', t('Каппа', 'Kappa'), ShieldCheck],
        ['items', t('Предметы', 'Items'), Package],
        ['keys', t('Ключи', 'Keys'), KeyRound],
      ].map(([id, label, Icon]) => (
        <button key={id} onClick={() => setTab(id)} aria-pressed={tab === id}>
          <Icon size={15} />
          {label}
        </button>
      ))}
    </div>
  )
}
export function Kappa({ quests, collection, toggle }) {
  const required = quests.filter((q) => q.kit?.kappa)
  const done = required.filter((q) => q.status === 'done').length
  const collector = quests.find((q) => q.kit?.collector)
  return (
    <div className="kappaSummary">
      <div>
        <strong>{t('Путь к Каппе', 'Road to Kappa')}</strong>
        <b>
          {done} / {required.length}
        </b>
      </div>
      {required.length > 0 && <progress max={required.length} value={done} />}
      {collector?.kit.level && (
        <small>
          {t(
            'По справочнику tarkov.dev · «Коллекционер» с ур.',
            'tarkov.dev · Collector unlocks at level',
          )}{' '}
          {collector.kit.level}
        </small>
      )}
      {collector && (
        <div className="kitOptions">
          <button aria-pressed={!collection} onClick={() => toggle(false)}>
            {t('Задания', 'Quests')}
          </button>
          <button aria-pressed={collection} onClick={() => toggle(true)}>
            {t('Вещи коллекционера', 'Collector items')}
          </button>
        </div>
      )}
    </div>
  )
}
function Tick({ checked, click, label }) {
  return (
    <button
      className="kitTick"
      role="checkbox"
      aria-label={label}
      aria-checked={checked}
      onClick={click}
    >
      {checked && <Check size={14} strokeWidth={3} />}
    </button>
  )
}
function Item({ row, marks, save, hide }) {
  const count = collected(row, marks),
    full = count === row.count
  const update = (value) => save(adjustItems(row, value))
  return (
    <div
      className={'kitRow ' + (full ? 'packed' : '')}
      onContextMenu={hide && ((event) => hide(event, row))}
      title={hide && hideHint}
    >
      <Tick label={row.title} checked={full} click={() => update(full ? 0 : row.count)} />
      <div>
        <strong>{row.title}</strong>
        <small>
          {row.fir && <em>{t('Найдено в рейде', 'Found in Raid')}</em>}
          {row.map && <em>{locations[row.map].title}</em>}
          {row.code.includes('+') && !row.options && <em>{t('Любой вариант', 'Any variant')}</em>}
        </small>
        {row.options && (
          <details className="kitAlternatives">
            <summary>
              {t('Подходящие предметы', 'Eligible items')} · {row.options.length}
            </summary>
            {row.options.map((title, i) => (
              <small key={i}>{title}</small>
            ))}
          </details>
        )}
        {row.parts.map((p) => (
          <small key={p.id}>
            {p.quest} · {p.action}
            {row.parts.length > 1 ? ' × ' + p.count : ''}
          </small>
        ))}
      </div>
      <div className="kitCount">
        {row.count > 1 && (
          <button
            title={t('Убавить', 'Decrease quantity')}
            disabled={!count}
            onClick={() => update(count - 1)}
          >
            <Minus size={13} />
          </button>
        )}
        <b>
          {count} / {row.count}
        </b>
        {row.count > 1 && (
          <button
            title={t('Добавить', 'Increase quantity')}
            disabled={full}
            onClick={() => update(count + 1)}
          >
            <Plus size={13} />
          </button>
        )}
      </div>
    </div>
  )
}
function KeyGroup({ row, marks, save, locate, locked, hide }) {
  const label = row.locks.map((k) => k.title).join(t(' или ', ' or '))
  const packed = !!marks[row.id]
  return (
    <div
      className={'kitRow ' + (packed ? 'packed' : '')}
      onContextMenu={(event) => hide(event, row)}
      title={hideKeyHint}
    >
      <Tick label={label} checked={packed} click={() => save({ [row.id]: packed ? 0 : 1 })} />
      <div className="keyBody">
        {row.locks.length > 1 && (
          <small>{t('Подойдёт один из ключей', 'Any one of these keys works')}</small>
        )}
        {row.optional && <small>{t('По желанию', 'Optional')}</small>}
        {row.locks.map((k) => (
          <div key={k.id}>
            <strong>{k.title}</strong>
            <div className="keyPlaces">
              {!k.points.length && (
                <small>
                  {locations[row.map].title} ·{' '}
                  {t('Нет координат замка', 'Lock location unavailable')}
                </small>
              )}
              {k.points.map((p, i) => (
                <button
                  key={i}
                  disabled={locked}
                  title={
                    locked
                      ? t(
                          'Во время рейда доступна только текущая карта',
                          'Only the current map is available during a raid',
                        )
                      : t('Показать замок на карте', 'Show lock on map')
                  }
                  onClick={() =>
                    locate(row.map, {
                      ...p,
                      type: 'key',
                      title: k.title,
                      hint: t('Место применения · ', 'Used for · ') + row.titles.join(', '),
                    })
                  }
                >
                  <MapPin size={13} />
                  {locations[row.map].title}
                  {k.points.length > 1 ? ' · ' + (i + 1) : ''}
                </button>
              ))}
            </div>
          </div>
        ))}
        {row.titles.map((title) => (
          <small key={title}>{title}</small>
        ))}
      </div>
    </div>
  )
}
export function SupplyView({ quests, tab, marks, save, location, locate, raid, home, visibility }) {
  const [query, search] = useState('')
  const [missing, setMissing] = useState(false)
  const [map, change] = useState(!raid && (home || tab === 'items') ? 'all' : location.id)
  const collection = tab === 'kappa'
  const { items, keys, skipped } = useMemo(
    () => supplies(quests, collection, visibility.hidden),
    [quests, collection, visibility.hidden],
  )
  const isKey = tab === 'keys'
  const rows = isKey ? keys : items
  const onMap = (row) => collection || map === 'all' || row.map === map
  const list = rows.filter(onMap)
  const hiddenRows = skipped.filter((row) => !!row.locks === isKey && onMap(row))
  const filled = (row) => (isKey ? !!marks[row.id] : collected(row, marks) === row.count)
  const done = list.filter(filled).length
  const match = (str) => normal(str).includes(normal(query.trim()))
  const shown = list.filter(
    (row) =>
      (!missing || !filled(row)) &&
      match(
        isKey
          ? [...row.locks.map((l) => l.title), ...row.titles, locations[row.map].title].join(' ')
          : [row.title, ...(row.options || []), ...row.parts.map((p) => p.quest)].join(' '),
      ),
  )
  return (
    <>
      {!collection && (
        <label className="kitMap">
          {isKey ? t('Локация', 'Location') : t('Взять в рейд', 'Bring into raid')}
          <select value={map} onChange={(e) => change(e.target.value)}>
            <option value="all">{t('Все локации', 'All locations')}</option>
            {Object.values(locations).map((l) => (
              <option key={l.id} value={l.id}>
                {l.title} · {rows.filter((k) => k.map === l.id).length}
              </option>
            ))}
          </select>
        </label>
      )}
      <input
        placeholder={
          isKey ? t('Ключ или задание', 'Key or quest') : t('Предмет или задание', 'Item or quest')
        }
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <div className="kitInfo">
        <span>
          {isKey ? t('Взято', 'Packed') : t('Собрано', 'Collected')} · {done} / {list.length}
        </span>
        <button aria-pressed={missing} onClick={() => setMissing(!missing)}>
          {missing && <Check size={13} />}
          {t('Осталось', 'Remaining')}
        </button>
      </div>
      <div className="questRows kitRows">
        {hiddenRows.length > 0 && (
          <HiddenSupplies rows={hiddenRows} visibility={visibility} showMap={map === 'all'} />
        )}
        {!shown.length && (list.length > 0 || !hiddenRows.length) && (
          <p>
            {query
              ? t('Ничего не найдено', 'No matches')
              : list.length
                ? t('Все позиции отмечены', 'All items checked off')
                : isKey
                  ? t(
                      'Для активных заданий здесь нет известных ключей.',
                      'No known keys here for your active quests.',
                    )
                  : t(
                      'Для этих заданий ничего брать в рейд не нужно.',
                      'You don’t need to bring anything for these quests.',
                    )}
          </p>
        )}
        {shown.map((row) =>
          isKey ? (
            <KeyGroup
              key={row.id}
              {...{ row, marks, save, locate }}
              hide={visibility.hide}
              locked={!!raid && row.map !== raid.Map}
            />
          ) : (
            <Item
              key={row.id}
              {...{ row, marks, save }}
              hide={collection ? undefined : visibility.hide}
            />
          ),
        )}
      </div>
      <p>
        {collection
          ? t(
              'Список «Коллекционера» доступен заранее.',
              'You can track Collector items before the quest unlocks.',
            )
          : isKey
            ? t('Кнопка с локацией покажет замок.', 'Click a location to see the lock.')
            : t(
                'Только для закладки, маркировки и использования в рейде.',
                'Only items to stash, mark targets or use in a raid.',
              )}{' '}
        {collection
          ? t('Отметки ставятся вручную.', 'Check items off manually.')
          : isKey
            ? hideKeyHint
            : hideHint}
      </p>
    </>
  )
}
