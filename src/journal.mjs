import { catalog, kit } from './quest-locale.mjs'
import { lang, t } from './i18n.mjs'
import { localizePoints } from './map-locale.mjs'
export const modes = {
  Pve: t('ПвЕ', 'PvE'),
  Regular: t('ПвП', 'PvP'),
  PvpSeason: t('ПвП · сезон', 'PvP · Seasonal'),
}
export const states = {
  none: t('Не взят', 'Not started'),
  active: t('Взят', 'Active'),
  done: t('Выполнен', 'Completed'),
  failed: t('Провален', 'Failed'),
}
// Keep the boundary with the saved statuses even when EFT rotates its logs.
export function startSeason(book, at) {
  if (!Number.isFinite(at) || at <= (book.seasonStart || 0)) return book
  const PvpSeason = {}
  for (const [id, record] of Object.entries(book.PvpSeason || {})) {
    if (!(record.at >= at)) continue
    PvpSeason[id] = record.log?.at < at ? { ...record, log: undefined } : record
  }
  return { ...book, seasonStart: at, PvpSeason }
}
export function mergeChanges(book, changes) {
  const next = { ...book }
  for (const { Mode, ID, Status, At } of changes) {
    if (
      !Object.hasOwn(modes, Mode) ||
      !Object.hasOwn(states, Status) ||
      !/^[a-f\d]{24}$/.test(ID) ||
      !Number.isFinite(At)
    )
      continue
    if (Mode === 'PvpSeason' && At < book.seasonStart) continue
    if ((next[Mode]?.[ID]?.at ?? 0) >= At) continue
    if (next[Mode] === book[Mode]) next[Mode] = { ...book[Mode] }
    next[Mode][ID] = { status: Status, at: At }
  }
  return next
}
export function questsFor(profile, map, progress = {}, data = { catalog, kit }) {
  const known = new Set(data.catalog.map((q) => q.id))
  const missing = Object.keys(profile || {})
    .filter((id) => !known.has(id))
    .map((id) => ({
      id,
      title: t('Без названия · ', 'Unknown quest · ') + id.slice(-8),
      objectives: [],
      missing: true,
    }))
  return [...data.catalog, ...missing].map((q) => {
    const record = profile?.[q.id]
    const objectives = q.objectives.map((o) => {
      const count = Number.isSafeInteger(o.count) && o.count > 0 ? o.count : 1
      const value = o.id && record?.status === 'active' ? progress[q.id + ':' + o.id] : 0
      const done = Number.isSafeInteger(value) ? Math.min(count, Math.max(0, value)) : 0
      return { ...o, count, progress: done, complete: done === count }
    })
    const targets = objectives.flatMap(({ id, hint, points, count, progress, complete }) =>
      complete
        ? []
        : points
            .filter((p) => p.map === map)
            .map((p) => ({
              ...p,
              hint,
              title: q.title,
              type: 'quest',
              id: q.id,
              objectiveId: id,
              count,
              progress,
            })),
    )
    return {
      ...q,
      kit: data.kit[q.id] || null,
      objectives,
      targets,
      status: record?.status || 'none',
      at: record?.at || 0,
      manual: record?.manual,
    }
  })
}

const aliases = {
  customs: {
    'Красный ангар': 'Биг Ред',
    Крепость: 'Крепость',
    'Старая АЗС': 'Старая заправка',
    'Новая АЗС': 'Новая заправка',
    'Склад 4': 'Четвёрка',
    Автостанция: 'Автобусы',
    КПП: 'Чекпоинт',
  },
  reserve: {
    'Белая ладья': 'Ладья',
    Dome: 'Купол',
    'Ангары К': 'Кэшки',
    Tarmac: 'Вертолёт',
    'Shipping Yard': 'Контейнеры',
    Mechanic: 'Механик',
    'д - Warehouse Bunkers': 'Подземные склады',
  },
  woods: {
    'Военный лагерь': 'Медлагерь',
    Хижина: 'Домик Диких',
    'Лагерь USEC': 'Юсеки',
    Лесопилка: 'Пилорама',
    Деревня: 'Деревня у машины',
  },
  shoreline: {
    Санаторий: 'Санка',
    Причал: 'Пирс',
    Метеостанция: 'Метео',
    Администрация: 'Админка',
    Электростанция: 'ГЭС',
  },
  factory: {
    Forklifts: 'Погрузчики',
    'Glass Hall': 'Стекляшка',
    Rafters: 'Балки',
    'Breach Room': 'Вышибная',
    Boilers: 'Бойлеры',
    'Blue Containers': 'Синие контейнеры',
    'Pumping Station': 'Насосная',
    'North Stairs': 'Северная лестница',
    'South Stairs': 'Южная лестница',
    'Wood Room': 'Деревяшка',
    Silos: 'Цистерны',
    Connector: 'Переход',
    'Scav Bunker': 'Бункер Диких',
    Platform: 'Платформа',
    Sinks: 'Умывальники',
    Hole: 'Дыра',
    'Underground Stash': 'Подземный тайник',
    'Locked Office': 'Закрытый офис',
    'East Halls': 'Восточный цех',
  },
  lighthouse: {
    Водоочистка: 'База отступников',
    'Lightkeeper Island': 'Остров Смотрителя',
    'Drug Lab': 'Нарколаба',
    'Pikes Peak Resort': 'Синее шале',
    'Red Brick': 'Красный кирпич',
    'Gunner Nest': 'Пулемёт',
    Pipes: 'Трубы',
    'Tennis Court': 'Корт',
    Convenience: 'Магазин',
    Hillside: 'Склон',
    Boathouses: 'Лодочные сараи',
    'Dead Tree': 'Сухое дерево',
  },
  interchange: {
    Электростанция: 'Электра',
    IDEA: 'Идея',
    OLI: 'Оли',
    Kiba: 'Киба',
    TECHLIGHT: 'Техлайт',
    Texho: 'Техно',
    Rasmussen: 'Расмуссен',
    EMERCOM: 'МЧС',
    Mantis: 'Мантис',
    Generic: 'Дженерик',
  },
  'streets-of-tarkov': {
    'Pinewood Hotel': 'Пайнвуд',
    Concordia: 'Конкордия',
    'Post Office': 'Почта',
    'Abandon Factory': 'Заброшка',
    School: 'Школа',
    'Vet Clinic': 'Ветеринарка',
    Shestyorochka: 'Шестёрочка',
    Tarbank: 'Тарбанк',
    'Cardinal Bank': 'Банк Кардинал',
    Чеканная: 'Чеканка',
  },
  'ground-zero': {
    TerraGroup: 'Терра',
    'ASAP Winery': 'Винный',
    Nakatani: 'Накатани',
    'Science Office': 'Кабинет учёного',
    Tarbank: 'Тарбанк',
    Skyside: 'Скайсайд',
    'GAGRIN Hotel': 'Гагарин',
    Empire: 'Импайр',
    'Capital Insight': 'Капитал',
    Fusion: 'Фьюжн',
  },
  'the-lab': {
    'Main Working Area': 'Центр',
    'Warehouse Gate': 'Ворота ангара',
    'Test Room': 'Тестовая',
    'Recreation Area': 'Зона отдыха',
    'Administrative Office': 'Админка',
    'Negotiation Room': 'Переговорка',
    'Control Room': 'Пультовая',
    Cafeteria: 'Столовая',
    'Warehouse Tunnels': 'Тоннели склада',
    Reception: 'Ресепшен',
  },
}
const extras = {
  customs: [
    ['Крэкхаус', 89, -149, 'Крекхаус · Медичка · Лаборатория'],
    ['Трёшка', 177, 155, 'Трёхэтажная общага'],
    ['Двушка', 232, 149, 'Двухэтажная общага'],
    ['Часы', 102, -6, 'Бензовоз'],
    ['Времянка', 370, -50, 'Домик с неизвестным ключом'],
  ],
  terminal: [
    ['Пирс', -259, 341, 'Дверь к пирсу'],
    ['Black Division', 69, -156, 'Дверь с ключ-картой'],
  ],
  'the-labyrinth': [
    ['Мастерская', -9, 28],
    ['Пыточная', 17, 6],
    ['Путь наверх', -7, 40],
  ],
  icebreaker: [
    ['Вертолёт', 0, -66],
    ['Жилые отсеки', 0, 33],
    ['С-1', -5.25, 28.39],
    ['С-3', 11.43, 41.63],
  ],
}
export function withCallouts(base, id) {
  const result = base
    .filter((p) => p.type !== 'quest')
    .map((p) => {
      const title = lang === 'ru' && p.type === 'label' && aliases[id]?.[p.title]
      if (!title || title === p.title) return p
      return { ...p, title, hint: p.title }
    })
  for (const [title, x, z, hint] of extras[id] || [])
    result.push({ title, type: 'label', x, y: 0, z, hint })
  return localizePoints(result, id)
}
export function nearest(points, position) {
  if (!position) return []
  const result = []
  for (const p of points
    .filter((p) => p.type === 'label')
    .map((p) => ({ ...p, distance: Math.hypot(p.x - position.x, p.z - position.z) }))
    .sort((a, b) => a.distance - b.distance)) {
    if (result.some((q) => q.title === p.title || Math.hypot(p.x - q.x, p.z - q.z) < 10)) continue
    result.push(p)
    if (result.length === 3) break
  }
  return result
}
