/**
 * Safe localStorage wrapper: preferences simply do not persist when storage is
 * blocked (private browsing, strict cookie settings) instead of breaking the app.
 */

export function readPreference(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writePreference(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage unavailable: keep the preference for this session only
  }
}
