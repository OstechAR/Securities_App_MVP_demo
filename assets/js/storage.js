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

/** Like readJSON but guarantees the stored value has the expected shape. */
export function readArray(key) {
  const value = readJSON(key, []);
  return Array.isArray(value) ? value : [];
}

export function readObject(key) {
  const value = readJSON(key, {});
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

/** Returns false when the value could not be saved (storage full or blocked). */
export function writeJSON(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeKey(key) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    /* non-essential */
  }
}
