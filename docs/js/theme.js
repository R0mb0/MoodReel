/**
 * Theme Controller
 * Supports automatic OS preference detection ('auto') and manual overrides ('light' | 'dark').
 */

import { readPreference, writePreference } from './storage.js';

const STORAGE_KEY = 'moodreel_theme';
const MODES = ['auto', 'light', 'dark'];

const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
let currentMode = 'auto';

function resolveTheme(mode) {
  if (mode === 'auto') {
    return mediaQuery.matches ? 'dark' : 'light';
  }
  return mode;
}

function applyTheme(mode) {
  currentMode = MODES.includes(mode) ? mode : 'auto';

  document.documentElement.setAttribute('data-theme', resolveTheme(currentMode));
  document.documentElement.setAttribute('data-theme-mode', currentMode);

  document.querySelectorAll('[data-theme-option]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.themeOption === currentMode));
  });
}

export function initTheme() {
  applyTheme(readPreference(STORAGE_KEY));

  // React dynamically when OS theme changes while in 'auto' mode
  mediaQuery.addEventListener('change', () => {
    if (currentMode === 'auto') applyTheme('auto');
  });

  document.getElementById('theme-toggle')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-theme-option]');
    if (!btn) return;
    applyTheme(btn.dataset.themeOption);
    writePreference(STORAGE_KEY, currentMode);
  });
}
