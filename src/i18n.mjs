export function resolveLanguage(system, preference) {
  if (preference === 'ru' || preference === 'en') return preference
  return /^ru(?:$|[-_])/i.test(system || '') ? 'ru' : 'en'
}
const browser = typeof window !== 'undefined'
export const systemLanguage = browser
  ? window.azimutSystemLanguage || navigator.language
  : process.env.AZIMUT_LANG || 'ru'
export const preferenceKey = 'azimut-language'
function storedPreference() {
  try {
    const saved = window.localStorage.getItem(preferenceKey)
    if (saved === 'en' || saved === 'ru') return saved
  } catch {
    /* Local storage may be disabled in a browser preview. */
  }
  return 'system'
}
export const preference = browser ? storedPreference() : 'system'
export const lang = resolveLanguage(systemLanguage, preference)
export const locale = lang === 'ru' ? 'ru-RU' : 'en-US'
export const t = (ru, en) => (lang === 'ru' ? ru : en)
export const languageName = { en: 'English', ru: 'Русский' }

const errors = new Map([
  [
    'Точка сохранена. Не удалось безвозвратно удалить снимок.',
    'Point saved. Could not permanently delete the screenshot.',
  ],
  [
    'Windows не приняла Insert. Автоснимки приостановлены до следующего рейда.',
    'Windows rejected Insert. Automatic screenshots are paused until the next raid.',
  ],
  [
    'Точка сохранена. Очередь очистки заполнена, снимок оставлен на диске.',
    'Point saved. Cleanup queue full. The screenshot was kept on disk.',
  ],
  [
    'Точка сохранена. Не удалось отправить снимок в корзину.',
    'Point saved. Could not move the screenshot to the Recycle Bin.',
  ],
  [
    'В имени файла нет координат EFT. Используй скриншот, сделанный самой игрой.',
    'No EFT coordinates in the filename. Use an in-game screenshot.',
  ],
  ['Некорректное число в имени файла', 'Invalid number in the filename'],
  ['Не удалось определить направление камеры', 'Could not determine camera direction'],
  [
    'Не удалось прочитать архив. Запись отключена, исходный файл сохранён.',
    'Could not read the archive. Recording is disabled. The original file is intact.',
  ],
  ['Не удалось записать историю рейдов на диск', 'Could not write raid history to disk'],
  [
    'Не удалось прочитать результаты рейдов из журнала EFT',
    'Could not read raid outcomes from the EFT log',
  ],
  ['Не удалось прочитать уведомления о заданиях EFT', 'Could not read EFT quest notifications'],
  ['Неизвестная локация в логе EFT', 'Unknown location in the EFT log'],
])
export const localizeError = (message) => (lang === 'en' ? (errors.get(message) ?? message) : message)
