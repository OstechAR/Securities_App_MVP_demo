/** localStorage wrapper that never throws (private mode, blocked storage, quotas). */
const PREFIX = 'aperture:';

export function readJSON(key, fallback) {
  try {
    const value = localStorage.getItem(PREFIX + key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

export function writeJSON(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* non-essential */
  }
}
