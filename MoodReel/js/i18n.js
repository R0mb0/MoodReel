/**
 * Language Controller
 * Detects the browser language on first visit and supports a manual override (EN / IT).
 *
 * - t(key, params) resolves a string; `key_one` is used automatically when params.count === 1.
 * - Static markup is translated through data-i18n* attributes (see applyTranslations).
 * - Keys ending in `.html` contain trusted markup: escape any user-provided params.
 */

import { readPreference, writePreference } from './storage.js';
import { en } from './locales/en.js';
import { it } from './locales/it.js';

const STORAGE_KEY = 'moodreel_language';
const DICTIONARIES = { en, it };
const LOCALES = { en: 'en-US', it: 'it-IT' };
const DEFAULT_LANGUAGE = 'en';

const listeners = new Set();
let currentLanguage = DEFAULT_LANGUAGE;

function detectLanguage() {
  const saved = readPreference(STORAGE_KEY);
  if (Object.hasOwn(DICTIONARIES, saved ?? '')) return saved;

  const preferred = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const tag of preferred) {
    const base = String(tag || '').toLowerCase().split('-')[0];
    if (Object.hasOwn(DICTIONARIES, base)) return base;
  }
  return DEFAULT_LANGUAGE;
}

export function t(key, params = {}) {
  const dict = DICTIONARIES[currentLanguage];
  const lookupKey = params.count === 1 && `${key}_one` in dict ? `${key}_one` : key;
  // Unknown keys are returned as-is, so real names (e.g. an artist) can pass through safely
  const value = dict[lookupKey] ?? en[lookupKey] ?? key;
  if (typeof value !== 'string') return value;
  return value.replace(/\{(\w+)\}/g, (match, name) =>
    name in params ? String(params[name]) : match
  );
}

export function moodText(moodId, field) {
  return t(`mood.${moodId}.${field}`);
}

export function getLocale() {
  return LOCALES[currentLanguage];
}

export function formatNumber(value, fractionDigits = 0) {
  return value.toLocaleString(getLocale(), {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
    useGrouping: false,
  });
}

export function onLanguageChange(listener) {
  listeners.add(listener);
}

/** Translates every element carrying data-i18n, data-i18n-html, data-i18n-title or data-i18n-aria-label. */
export function applyTranslations(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  root.querySelectorAll('[data-i18n-html]').forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml);
  });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
  });
  root.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nAriaLabel));
  });
}

function applyLanguage(language) {
  currentLanguage = language;
  document.documentElement.lang = language;
  document.title = t('app.title');
  applyTranslations();

  document.querySelectorAll('[data-language-option]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.languageOption === language));
  });
}

export function initLanguage() {
  applyLanguage(detectLanguage());

  document.getElementById('language-toggle')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-language-option]');
    if (!btn) return;
    const next = btn.dataset.languageOption;
    writePreference(STORAGE_KEY, next);
    if (next === currentLanguage) return;
    applyLanguage(next);
    listeners.forEach((listener) => listener());
  });
}
