import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveLanguage } from '../src/i18n.mjs'
test('system language, English fallback and user override', () => {
  for (const language of ['ru', 'ru-RU', 'RU_by'])
    assert.equal(resolveLanguage(language, 'system'), 'ru')
  for (const language of ['en', 'en-GB', 'de-DE', 'uk-UA', 'es', 'ruins', undefined])
    assert.equal(resolveLanguage(language, 'system'), 'en')
  assert.equal(resolveLanguage('de', 'ru'), 'ru')
  assert.equal(resolveLanguage('ru', 'en'), 'en')
  assert.equal(resolveLanguage('ru', 'invalid'), 'ru')
})
