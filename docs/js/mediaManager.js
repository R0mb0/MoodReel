/**
 * MoodReel Media Manager
 * Memory-safe file ingestion, zero-dependency EXIF date reader,
 * lightweight thumbnail generation, sorting, shuffling, and bulk operations.
 */

import { getState, setState, invalidateExport } from './state.js';
import { formatNumber, getLocale, t } from './i18n.js';

const THUMB_MAX_SIZE = 160;
const INGEST_CONCURRENCY = 4;

let idCounter = 0;

function createMediaId() {
  idCounter += 1;
  return `media_${Date.now()}_${idCounter}_${Math.random().toString(36).slice(2, 7)}`;
}

/* ==========================================================================
   Formatting Utilities
   ========================================================================== */

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  return `${formatNumber(value, value >= 10 ? 1 : 2)} ${units[unitIdx]}`;
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  const totalSec = Math.round(seconds);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins === 0) return `${seconds < 10 ? formatNumber(seconds, 1) : totalSec}s`;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatDate(timestamp) {
  if (!Number.isFinite(timestamp)) return t('common.unknown');
  const d = new Date(timestamp);
  return d.toLocaleDateString(getLocale(), {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

export function formatDateTime(timestamp) {
  if (!Number.isFinite(timestamp)) return t('common.unknown');
  const d = new Date(timestamp);
  return d.toLocaleString(getLocale(), {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getShortFormat(file) {
  const mime = file.type || '';
  if (mime.includes('/')) {
    return mime.split('/')[1].toUpperCase().replace('QUICKTIME', 'MOV').replace('X-MATROSKA', 'MKV');
  }
  const parts = file.name.split('.');
  return parts.length > 1 ? parts.pop().toUpperCase() : 'FILE';
}

/* ==========================================================================
   Lightweight Zero-Dependency EXIF Date Reader (JPEG)
   ========================================================================== */

function parseExifDateString(raw) {
  // Expected format: "YYYY:MM:DD HH:MM:SS"
  const match = /^(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/.exec(raw.trim());
  if (!match) return null;
  const [, y, m, d, hh, mm, ss] = match.map(Number);
  if (y < 1970 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const ts = new Date(y, m - 1, d, hh, mm, ss).getTime();
  return Number.isFinite(ts) ? ts : null;
}

function readAsciiString(view, start, length) {
  let out = '';
  const end = Math.min(view.byteLength, start + length);
  for (let i = start; i < end; i += 1) {
    const code = view.getUint8(i);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

function findDateTagInIfd(view, tiffStart, ifdOffset, littleEndian, targetTags) {
  const dirStart = tiffStart + ifdOffset;
  if (dirStart + 2 > view.byteLength) return { date: null, exifPointer: null };

  const entryCount = view.getUint16(dirStart, littleEndian);
  let dateFound = null;
  let exifPointer = null;

  for (let i = 0; i < entryCount; i += 1) {
    const entryOffset = dirStart + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;

    const tag = view.getUint16(entryOffset, littleEndian);
    const type = view.getUint16(entryOffset + 2, littleEndian);
    const count = view.getUint32(entryOffset + 4, littleEndian);

    if (tag === 0x8769) {
      exifPointer = view.getUint32(entryOffset + 8, littleEndian);
    }

    if (targetTags.includes(tag) && type === 2 && count >= 19) {
      const valueOffset = tiffStart + view.getUint32(entryOffset + 8, littleEndian);
      if (valueOffset + count <= view.byteLength) {
        const str = readAsciiString(view, valueOffset, count);
        const ts = parseExifDateString(str);
        if (ts) {
          dateFound = ts;
          if (tag === 0x9003) break; // DateTimeOriginal is top priority
        }
      }
    }
  }

  return { date: dateFound, exifPointer };
}

async function extractExifDateTaken(file) {
  const isJpeg =
    file.type === 'image/jpeg' || /\.jpe?g$/i.test(file.name);
  if (!isJpeg) return null;

  try {
    const slice = file.slice(0, 131072); // Read only first 128 KB
    const buffer = await slice.arrayBuffer();
    const view = new DataView(buffer);

    if (view.byteLength < 12 || view.getUint16(0, false) !== 0xffd8) {
      return null;
    }

    let offset = 2;
    while (offset + 4 < view.byteLength) {
      const marker = view.getUint16(offset, false);
      offset += 2;

      if (marker === 0xffe1) {
        // APP1 segment
        const header = readAsciiString(view, offset + 2, 4);
        if (header !== 'Exif') return null;

        const tiffStart = offset + 8;
        if (tiffStart + 8 > view.byteLength) return null;

        const byteOrder = view.getUint16(tiffStart, false);
        const littleEndian = byteOrder === 0x4949;
        if (!littleEndian && byteOrder !== 0x4d4d) return null;

        const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
        const ifd0 = findDateTagInIfd(view, tiffStart, firstIfdOffset, littleEndian, [0x0132]);

        if (ifd0.exifPointer) {
          const exifIfd = findDateTagInIfd(
            view,
            tiffStart,
            ifd0.exifPointer,
            littleEndian,
            [0x9003, 0x9004]
          );
          if (exifIfd.date) return exifIfd.date;
        }
        return ifd0.date;
      }

      if ((marker & 0xff00) !== 0xff00) break;
      const segLength = view.getUint16(offset, false);
      if (segLength < 2) break;
      offset += segLength;
    }
  } catch {
    return null;
  }

  return null;
}

/* ==========================================================================
   Memory-Safe Thumbnail & Metadata Extraction
   ========================================================================== */

function drawToThumbnailBlob(source, srcWidth, srcHeight) {
  return new Promise((resolve) => {
    const scale = Math.min(1, THUMB_MAX_SIZE / Math.max(srcWidth || 1, srcHeight || 1));
    const width = Math.max(1, Math.round(srcWidth * scale));
    const height = Math.max(1, Math.round(srcHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      resolve(null);
      return;
    }

    ctx.drawImage(source, 0, 0, width, height);
    canvas.toBlob(
      (blob) => {
        resolve(blob ? URL.createObjectURL(blob) : null);
      },
      'image/jpeg',
      0.72
    );
  });
}

async function processImageFile(file) {
  const exifDate = await extractExifDateTaken(file);
  const dateTaken = exifDate ?? (file.lastModified || Date.now());
  const dateSource = exifDate ? 'exif' : 'file';

  let width = 0;
  let height = 0;
  let thumbUrl = null;

  try {
    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
      thumbUrl = await drawToThumbnailBlob(bitmap, width, height);
      bitmap.close();
    } else {
      throw new Error('createImageBitmap unavailable');
    }
  } catch {
    // Fallback to HTMLImageElement (handles SVG and legacy edge cases)
    const tempUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = tempUrl;
      });
      width = img.naturalWidth || 0;
      height = img.naturalHeight || 0;
      thumbUrl = await drawToThumbnailBlob(img, width || 160, height || 160);
    } catch {
      // Keep item with placeholder thumbnail
    } finally {
      URL.revokeObjectURL(tempUrl);
    }
  }

  return {
    id: createMediaId(),
    file,
    type: 'image',
    name: file.name,
    format: getShortFormat(file),
    size: file.size,
    width,
    height,
    duration: null,
    customDuration: null, // null => Auto (controlled by Mood Engine)
    dateTaken,
    dateSource,
    thumbUrl,
    objectUrl: null, // Never hold full-res blob URLs permanently in RAM
  };
}

function processVideoFile(file) {
  return new Promise((resolve) => {
    const tempUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    let settled = false;
    let width = 0;
    let height = 0;
    let duration = 0;

    const finish = (thumbUrl = null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.onerror = null;
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(tempUrl);

      resolve({
        id: createMediaId(),
        file,
        type: 'video',
        name: file.name,
        format: getShortFormat(file),
        size: file.size,
        width,
        height,
        duration: Number.isFinite(duration) ? duration : 0,
        customDuration: null,
        dateTaken: file.lastModified || Date.now(),
        dateSource: 'file',
        thumbUrl,
        objectUrl: null,
      });
    };

    const timeoutId = window.setTimeout(() => finish(null), 4500);

    video.onloadedmetadata = () => {
      width = video.videoWidth || 0;
      height = video.videoHeight || 0;
      duration = Number.isFinite(video.duration) ? video.duration : 0;

      const seekTarget = duration > 0.4 ? Math.min(0.5, duration * 0.1) : 0;
      try {
        video.currentTime = seekTarget;
      } catch {
        finish(null);
      }
    };

    video.onseeked = async () => {
      try {
        const thumbUrl = await drawToThumbnailBlob(
          video,
          width || 160,
          height || 90
        );
        finish(thumbUrl);
      } catch {
        finish(null);
      }
    };

    video.onerror = () => finish(null);
    video.src = tempUrl;
  });
}

function isSupportedMediaFile(file) {
  if (!file) return false;
  if (file.type.startsWith('image/') || file.type.startsWith('video/')) {
    return true;
  }
  return /\.(jpe?g|png|webp|gif|bmp|avif|svg|mp4|webm|mov|m4v|ogv|mkv)$/i.test(file.name);
}

function detectMediaKind(file) {
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('image/')) return 'image';
  return /\.(mp4|webm|mov|m4v|ogv|mkv)$/i.test(file.name) ? 'video' : 'image';
}

/* ==========================================================================
   Public State Operations
   ========================================================================== */

export async function importMediaFiles(fileList, { insertAt = null, onProgress = null } = {}) {
  const allFiles = Array.from(fileList || []);
  const validFiles = allFiles.filter(isSupportedMediaFile);
  const skippedCount = allFiles.length - validFiles.length;

  if (validFiles.length === 0) {
    return { added: 0, skipped: skippedCount };
  }

  const results = new Array(validFiles.length);
  let completed = 0;
  let cursor = 0;

  async function worker() {
    while (cursor < validFiles.length) {
      const idx = cursor;
      cursor += 1;
      const file = validFiles[idx];
      const kind = detectMediaKind(file);
      results[idx] =
        kind === 'video'
          ? await processVideoFile(file)
          : await processImageFile(file);
      completed += 1;
      if (onProgress) onProgress(completed, validFiles.length);
    }
  }

  const workerCount = Math.min(INGEST_CONCURRENCY, validFiles.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  // Sort the incoming batch chronologically by dateTaken by default
  results.sort((a, b) => a.dateTaken - b.dateTaken || a.name.localeCompare(b.name));

  const state = getState();
  const nextMedia = [...state.media];

  if (insertAt !== null && Number.isInteger(insertAt)) {
    const safeIndex = Math.max(0, Math.min(insertAt, nextMedia.length));
    nextMedia.splice(safeIndex, 0, ...results);
  } else {
    nextMedia.push(...results);
  }

  invalidateExport();
  setState({ media: nextMedia });

  return { added: results.length, skipped: skippedCount };
}

function revokeItemResources(item) {
  if (!item) return;
  if (item.thumbUrl && item.thumbUrl.startsWith('blob:')) {
    URL.revokeObjectURL(item.thumbUrl);
  }
  if (item.objectUrl && item.objectUrl.startsWith('blob:')) {
    URL.revokeObjectURL(item.objectUrl);
  }
}

export function removeMediaItem(id) {
  const state = getState();
  const target = state.media.find((item) => item.id === id);
  if (!target) return;

  revokeItemResources(target);

  const nextSelected = new Set(state.selectedIds);
  nextSelected.delete(id);

  invalidateExport();
  setState({
    media: state.media.filter((item) => item.id !== id),
    selectedIds: nextSelected,
  });
}

export function removeSelectedMedia() {
  const state = getState();
  if (state.selectedIds.size === 0) return 0;

  let removedCount = 0;
  const remaining = [];

  for (const item of state.media) {
    if (state.selectedIds.has(item.id)) {
      revokeItemResources(item);
      removedCount += 1;
    } else {
      remaining.push(item);
    }
  }

  invalidateExport();
  setState({
    media: remaining,
    selectedIds: new Set(),
  });

  return removedCount;
}

export function moveMediaItem(index, delta) {
  const state = getState();
  const targetIndex = index + delta;
  if (
    index < 0 ||
    index >= state.media.length ||
    targetIndex < 0 ||
    targetIndex >= state.media.length
  ) {
    return false;
  }

  const nextMedia = [...state.media];
  const [moved] = nextMedia.splice(index, 1);
  nextMedia.splice(targetIndex, 0, moved);

  invalidateExport();
  setState({ media: nextMedia });
  return true;
}

export function reorderMediaItem(fromIndex, toIndex) {
  const state = getState();
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= state.media.length ||
    toIndex >= state.media.length
  ) {
    return false;
  }

  const nextMedia = [...state.media];
  const [moved] = nextMedia.splice(fromIndex, 1);
  nextMedia.splice(toIndex, 0, moved);

  invalidateExport();
  setState({ media: nextMedia });
  return true;
}

export function shuffleMedia() {
  const state = getState();
  if (state.media.length < 2) return false;

  const originalIds = state.media.map((m) => m.id).join(',');
  const nextMedia = [...state.media];

  // Fisher-Yates shuffle (retry once if identical by coincidence on tiny lists)
  for (let attempt = 0; attempt < 3; attempt += 1) {
    for (let i = nextMedia.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [nextMedia[i], nextMedia[j]] = [nextMedia[j], nextMedia[i]];
    }
    if (nextMedia.map((m) => m.id).join(',') !== originalIds) break;
  }

  invalidateExport();
  setState({ media: nextMedia });
  return true;
}

export function sortMediaByDate(direction = 'asc') {
  const state = getState();
  if (state.media.length < 2) return;

  const factor = direction === 'desc' ? -1 : 1;
  const nextMedia = [...state.media].sort((a, b) => {
    const diff = (a.dateTaken - b.dateTaken) * factor;
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name) * factor;
  });

  invalidateExport();
  setState({ media: nextMedia });
}

export function toggleSelectItem(id, forceState = null) {
  const state = getState();
  const nextSelected = new Set(state.selectedIds);
  const shouldSelect = forceState !== null ? forceState : !nextSelected.has(id);

  if (shouldSelect) {
    nextSelected.add(id);
  } else {
    nextSelected.delete(id);
  }

  setState({ selectedIds: nextSelected });
}

export function toggleSelectAll(checked) {
  const state = getState();
  const nextSelected = checked
    ? new Set(state.media.map((item) => item.id))
    : new Set();
  setState({ selectedIds: nextSelected });
}

export function clearSelection() {
  if (getState().selectedIds.size === 0) return;
  setState({ selectedIds: new Set() });
}

export function updateItemCustomDuration(id, rawValue) {
  const state = getState();
  const parsed = rawValue === '' || rawValue === null ? null : Number(rawValue);
  const safeVal =
    parsed !== null && Number.isFinite(parsed)
      ? Math.max(0.5, Math.min(30, Math.round(parsed * 10) / 10))
      : null;

  const nextMedia = state.media.map((item) =>
    item.id === id ? { ...item, customDuration: safeVal } : item
  );

  invalidateExport();
  setState({ media: nextMedia });
}

export function getMediaStats(media) {
  let photos = 0;
  let videos = 0;
  let totalBytes = 0;

  for (const item of media) {
    if (item.type === 'video') videos += 1;
    else photos += 1;
    totalBytes += item.size || 0;
  }

  return { total: media.length, photos, videos, totalBytes };
}