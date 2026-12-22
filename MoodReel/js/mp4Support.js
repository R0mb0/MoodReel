import { t } from './i18n.js';

/**
 * MoodReel MP4 / WebM Native Recording Helper
 * - Detects browser support for native H.264/AAC MP4 recording via MediaRecorder
 * - Prioritizes audio-capable MP4 codecs when audio tracks are present
 * - Falls back safely to WebM when a browser/OS lacks MP4 encoding support
 */

const MP4_AUDIO_CANDIDATES = [
  'video/mp4;codecs=avc1.640028,mp4a.40.2', // H.264 High L4.0 + AAC (ideal for 1080p)
  'video/mp4;codecs=avc1.4d002a,mp4a.40.2', // H.264 Main L4.2 + AAC
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2', // H.264 Baseline L3.0 + AAC
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4;codecs=h264,aac',
  'video/mp4',
];

const MP4_VIDEO_ONLY_CANDIDATES = [
  'video/mp4;codecs=avc1.640028',
  'video/mp4;codecs=avc1.4d002a',
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4;codecs=avc1',
  'video/mp4',
];

const WEBM_AUDIO_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

const WEBM_VIDEO_ONLY_CANDIDATES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

function isMimeSupported(mimeType) {
  if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') {
    return false;
  }
  if (typeof window.MediaRecorder.isTypeSupported !== 'function') {
    return false;
  }
  try {
    return window.MediaRecorder.isTypeSupported(mimeType);
  } catch {
    return false;
  }
}

export function getExtensionForMimeType(mimeType = '') {
  const lower = String(mimeType || '').toLowerCase();
  if (lower.includes('mp4')) return 'mp4';
  return 'webm';
}

export function getOrderedMimeCandidates(preferredFormat = 'mp4', { hasAudio = true } = {}) {
  const normalized = String(preferredFormat || 'mp4').toLowerCase() === 'webm' ? 'webm' : 'mp4';
  const mp4List = hasAudio ? MP4_AUDIO_CANDIDATES : MP4_VIDEO_ONLY_CANDIDATES;
  const webmList = hasAudio ? WEBM_AUDIO_CANDIDATES : WEBM_VIDEO_ONLY_CANDIDATES;

  return normalized === 'mp4'
    ? [...mp4List, ...webmList]
    : [...webmList, ...mp4List];
}

export function getMp4SupportInfo({ hasAudio = true } = {}) {
  const list = hasAudio ? MP4_AUDIO_CANDIDATES : MP4_VIDEO_ONLY_CANDIDATES;
  const supportedMime = list.find((mime) => isMimeSupported(mime)) || '';

  return {
    supported: Boolean(supportedMime),
    bestMimeType: supportedMime,
    label: supportedMime ? 'MP4 (H.264/AAC)' : 'WebM (fallback)',
  };
}

export function pickRecordingFormat(preferredFormat = 'mp4', { hasAudio = true } = {}) {
  const normalized = String(preferredFormat || 'mp4').toLowerCase() === 'webm' ? 'webm' : 'mp4';
  const candidates = getOrderedMimeCandidates(normalized, { hasAudio });
  const chosenMime = candidates.find((mime) => isMimeSupported(mime)) || '';
  const extension = getExtensionForMimeType(chosenMime);
  const isMp4 = extension === 'mp4';

  return {
    mimeType: chosenMime,
    extension,
    isMp4,
    usedFallback: normalized === 'mp4' && !isMp4,
    preferredFormat: normalized,
  };
}

/**
 * Safely instantiates a MediaRecorder on `stream`, trying the best supported MIME type.
 * If a browser reports `isTypeSupported` as true but throws on construction (common on
 * some Linux Chromium builds for H.264), it automatically falls through to the next codec.
 */
export function createSafeMediaRecorder(
  stream,
  {
    preferredFormat = 'mp4',
    hasAudio = null,
    videoBitsPerSecond = null,
    audioBitsPerSecond = 128000,
  } = {}
) {
  if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') {
    throw new Error(t('render.errorRecorder'));
  }

  const normalized = String(preferredFormat || 'mp4').toLowerCase() === 'webm' ? 'webm' : 'mp4';
  const streamHasAudio =
    hasAudio !== null
      ? Boolean(hasAudio)
      : Boolean(stream && typeof stream.getAudioTracks === 'function' && stream.getAudioTracks().length > 0);

  const ordered = getOrderedMimeCandidates(normalized, { hasAudio: streamHasAudio });
  const supportedFirst = ordered.filter((mime) => isMimeSupported(mime));
  const attempts = [...supportedFirst, '']; // Empty string lets the browser pick its default

  let lastError = null;

  for (const candidate of attempts) {
    const options = {};
    if (candidate) options.mimeType = candidate;
    if (videoBitsPerSecond && Number.isFinite(videoBitsPerSecond)) {
      options.videoBitsPerSecond = Math.round(videoBitsPerSecond);
    }
    if (streamHasAudio && audioBitsPerSecond && Number.isFinite(audioBitsPerSecond)) {
      options.audioBitsPerSecond = Math.round(audioBitsPerSecond);
    }

    try {
      const recorder = new window.MediaRecorder(stream, options);
      // Safari may expose an empty recorder.mimeType until recording starts; fall back to candidate.
      const actualMime = recorder.mimeType || candidate || 'video/webm';
      const extension = getExtensionForMimeType(actualMime);
      const isMp4 = extension === 'mp4';

      return {
        recorder,
        mimeType: actualMime,
        extension,
        isMp4,
        preferredFormat: normalized,
        usedFallback: normalized === 'mp4' && !isMp4,
      };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error('Could not initialize a video recorder in this browser.');
}