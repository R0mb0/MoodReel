/**
 * Theme Controller
 * Supports automatic OS preference detection ('auto') and manual overrides ('light' | 'dark').
 */

const STORAGE_KEY = 'moodreel_theme';
const MODES = ['auto', 'light', 'dark'];

const ICONS = {
  auto: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line></svg>`,
  light: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path></svg>`,
  dark: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path></svg>`,
};

const LABELS = {
  auto: 'Auto',
  light: 'Light',
  dark: 'Dark',
};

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
  const effective = resolveTheme(currentMode);

  document.documentElement.setAttribute('data-theme', effective);
  document.documentElement.setAttribute('data-theme-mode', currentMode);
  localStorage.setItem(STORAGE_KEY, currentMode);

  const iconSlot = document.getElementById('theme-icon');
  const labelSlot = document.getElementById('theme-label');
  const toggleBtn = document.getElementById('theme-toggle-btn');

  if (iconSlot) iconSlot.innerHTML = ICONS[currentMode];
  if (labelSlot) labelSlot.textContent = LABELS[currentMode];
  if (toggleBtn) {
    toggleBtn.setAttribute(
      'title',
      `Theme: ${LABELS[currentMode]} (${effective}). Click to switch.`
    );
  }
}

export function initTheme() {
  const saved = localStorage.getItem(STORAGE_KEY) || 'auto';
  applyTheme(saved);

  // React dynamically when OS theme changes while in 'auto' mode
  mediaQuery.addEventListener('change', () => {
    if (currentMode === 'auto') {
      applyTheme('auto');
    }
  });

  const toggleBtn = document.getElementById('theme-toggle-btn');
  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      const nextIndex = (MODES.indexOf(currentMode) + 1) % MODES.length;
      applyTheme(MODES[nextIndex]);
    });
  }
}