const MAX_PATH_BYTES = 512;
const MAX_SEGMENT_BYTES = 128;
const WINDOWS_DEVICE_STEMS = new Set([
  'CON', 'PRN', 'AUX', 'NUL', 'CLOCK$',
  ...Array.from({ length: 9 }, (_, index) => `COM${index + 1}`),
  ...Array.from({ length: 9 }, (_, index) => `LPT${index + 1}`),
]);

function invalidPath() {
  throw new Error('invalid_package_path');
}

function hasUnpairedSurrogate(value) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xD800 && code <= 0xDBFF) {
      const next = value.charCodeAt(index + 1);
      if (next < 0xDC00 || next > 0xDFFF) return true;
      index += 1;
    } else if (code >= 0xDC00 && code <= 0xDFFF) {
      return true;
    }
  }
  return false;
}

function portableCollisionKey(path) {
  return path.split('/').map((segment) => segment.normalize('NFC').replace(/[. ]+$/u, '').toLowerCase()).join('/');
}

export function normalizePortablePath(path) {
  if (typeof path !== 'string' || path.length === 0 || hasUnpairedSurrogate(path)
    || path.startsWith('/') || path.includes('\\') || /[\u0000-\u001F\u007F-\u009F]/u.test(path)
    || Buffer.byteLength(path, 'utf8') > MAX_PATH_BYTES) {
    invalidPath();
  }

  const segments = path.split('/');
  for (const segment of segments) {
    const deviceStem = segment.split('.', 1)[0].toUpperCase();
    if (segment.length === 0 || segment === '.' || segment === '..' || /[. ]$/u.test(segment)
      || segment.includes(':') || Buffer.byteLength(segment, 'utf8') > MAX_SEGMENT_BYTES
      || WINDOWS_DEVICE_STEMS.has(deviceStem)) {
      invalidPath();
    }
  }

  return path;
}

export function assertNoPortableCollisions(paths) {
  const seen = new Set();
  for (const path of paths) {
    if (typeof path !== 'string') invalidPath();
    const key = portableCollisionKey(path);
    if (seen.has(key)) throw new Error('portable_path_collision');
    seen.add(key);
    normalizePortablePath(path);
  }
}
