/**
 * Central Reactive Store for MoodReel
 * Designed for non-destructive wizard navigation and safe memory cleanup.
 */

function generateSeed() {
  return Math.floor(Math.random() * 1_000_000_000);
}

function createInitialState() {
  return {
    currentStep: 1,
    maxReachedStep: 1,

    // Media items array (populated in Iteration 2)
    // Item shape: { id, file, type, name, size, width, height, duration, dateTaken, thumbUrl, objectUrl, customDuration }
    media: [],
    selectedIds: new Set(),

    // Mood & video settings (populated in Iteration 3)
    mood: 'happy',
    videoSettings: {
      aspectRatio: '16:9',
      resolution: '1080p',
      fps: 30,
      fitMode: 'blur-backdrop', // 'blur-backdrop' | 'cover'
      videoAudioMode: 'mute',   // 'mute' | 'mix'
      maxClipDuration: 8,
      outputFormat: 'mp4',      // 'mp4' | 'webm'
    },
    audioTrack: null, // { id, title, artist, mood, url, source, file }

    // Procedural randomness seed for Remix feature (Iterations 4-5)
    seed: generateSeed(),

    // Export state
    isRendering: false,
    renderProgress: 0,
    exportResult: {
      blobUrl: null,
      mimeType: null,
      extension: null,
      usedFormatFallback: false,
      duration: 0,
      isStale: false,
    },
  };
}

let state = createInitialState();
const listeners = new Set();

function notify(changedKeys = []) {
  for (const listener of listeners) {
    listener(state, changedKeys);
  }
}

export function getState() {
  return state;
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setState(patch) {
  const keys = Object.keys(patch);
  state = { ...state, ...patch };
  notify(keys);
}

export function updateVideoSettings(partialSettings) {
  const nextSettings = { ...state.videoSettings, ...partialSettings };
  if (partialSettings && 'outputFormat' in partialSettings) {
    nextSettings.outputFormat = nextSettings.outputFormat === 'webm' ? 'webm' : 'mp4';
  }
  state = {
    ...state,
    videoSettings: nextSettings,
  };
  invalidateExport();
  notify(['videoSettings', 'exportResult']);
}

export function invalidateExport() {
  if (state.exportResult.blobUrl) {
    state = {
      ...state,
      exportResult: { ...state.exportResult, isStale: true },
    };
  }
}

export function regenerateSeed() {
  invalidateExport();
  setState({ seed: generateSeed() });
}

/**
 * Safely release all Object URLs held in memory before resetting the project.
 */
export function resetState() {
  for (const item of state.media) {
    if (item.thumbUrl && item.thumbUrl.startsWith('blob:')) {
      URL.revokeObjectURL(item.thumbUrl);
    }
    if (item.objectUrl && item.objectUrl.startsWith('blob:')) {
      URL.revokeObjectURL(item.objectUrl);
    }
  }

  if (state.exportResult.blobUrl) {
    URL.revokeObjectURL(state.exportResult.blobUrl);
  }

  if (state.audioTrack?.objectUrl) {
    URL.revokeObjectURL(state.audioTrack.objectUrl);
  }

  state = createInitialState();
  notify(['reset']);
}