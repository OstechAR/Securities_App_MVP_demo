import { BREAKPOINTS } from './config.js';

/**
 * Device classification drives *structurally different* layouts:
 *  - mobile  (< 768px):  stacked single column, bottom tab bar, bottom-sheet assistant
 *  - tablet  (768–1199): two-column company workspace, bottom tab bar, wide sheet
 *  - desktop (>= 1200):  side-rail navigation, multi-column workspace, docked assistant
 */
export function classifyWidth(width) {
  if (width < BREAKPOINTS.tablet) return 'mobile';
  if (width < BREAKPOINTS.desktop) return 'tablet';
  return 'desktop';
}

function mediaMatches(win, query) {
  try {
    return Boolean(win.matchMedia && win.matchMedia(query).matches);
  } catch {
    return false;
  }
}

/**
 * Orientation comes from the physical screen where possible. Comparing
 * viewport width and height is wrong on phones: the on-screen keyboard
 * shrinks the viewport height and would flip a portrait phone to "landscape".
 */
function isLandscape(win, width, height) {
  const type = win.screen?.orientation?.type;
  if (typeof type === 'string') return type.startsWith('landscape');
  return width > height;
}

export function detectDeviceProfile(win = window) {
  const width = win.innerWidth;
  const height = win.innerHeight;
  return {
    device: classifyWidth(width),
    width,
    height,
    touch: mediaMatches(win, '(pointer: coarse)'),
    hover: mediaMatches(win, '(hover: hover)'),
    landscape: isLandscape(win, width, height),
  };
}

export function applyDeviceAttributes(profile, root = document.documentElement) {
  root.dataset.device = profile.device;
  root.dataset.input = profile.touch ? 'touch' : 'pointer';
  root.dataset.orientation = profile.landscape ? 'landscape' : 'portrait';
}

/** A layout-relevant change requires a re-render; pure size changes do not. */
export function isLayoutChange(prev, next) {
  return prev.device !== next.device || prev.landscape !== next.landscape || prev.touch !== next.touch;
}

/**
 * Watches viewport/input changes. Calls `onLayoutChange(profile)` only when the
 * device class, orientation or primary input changes (debounced).
 */
export function watchDevice(onLayoutChange, win = window) {
  let current = detectDeviceProfile(win);
  applyDeviceAttributes(current);
  let timer;
  const check = () => {
    const next = detectDeviceProfile(win);
    const changed = isLayoutChange(current, next);
    current = next;
    applyDeviceAttributes(next);
    if (changed) onLayoutChange(next);
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(check, 140);
  };
  win.addEventListener('resize', schedule);
  win.addEventListener('orientationchange', schedule);
  try {
    win.matchMedia('(pointer: coarse)').addEventListener('change', schedule);
  } catch {
    /* older browsers: resize covers most cases */
  }
  return current;
}
