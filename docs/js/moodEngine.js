/**
 * MoodReel Mood Engine & Expanded Audio Hub (Iteration 5.2 — Retry, Stability & Audio Fix)
 * - 6 director mood profiles with procedural transitions & pacing
 * - Retry-safe Internet Archive Open Audio discovery (concurrency queue + backoff + clean music filter)
 * - 4 Built-in Studio Synth presets per mood + unlimited on-demand procedural track composer
 * - Smart Remix track rotator
 */

import { getState, setState, invalidateExport } from './state.js';

/* ==========================================================================
   Seeded PRNG
   ========================================================================== */

export function createSeededRng(seed) {
  let a = (Number(seed) || 1) >>> 0;
  return function nextRandom() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickRandom(list, rng = Math.random) {
  if (!list || list.length === 0) return null;
  return list[Math.floor(rng() * list.length)];
}

/* ==========================================================================
   Mood Catalog (Director Profiles)
   ========================================================================== */

export const MOOD_PROFILES = {
  romantic: {
    id: 'romantic',
    name: 'Romantic',
    emoji: '💕',
    tagline: 'Soft dissolves, warm glow, gentle slow zooms',
    accent: '#e11d48',
    slideDurationRange: [3.8, 5.2],
    transitionDuration: 0.95,
    transitions: ['crossfade', 'soft-zoom', 'dip-warm'],
    motions: ['ken-burns-in-slow', 'ken-burns-out-slow', 'pan-gentle'],
    colorFilter: 'saturate(1.12) sepia(0.14) brightness(1.03) contrast(0.98)',
    vignette: 0.34,
    shakeIntensity: 0,
    paceLabel: 'Slow (3.8–5.2s / photo)',
    tags: ['Warm Glow', 'Soft Dissolve', 'Slow Zoom'],
    searchQuery: '(romantic OR piano OR acoustic OR love OR ballad OR strings OR tender)',
    synthPresets: [
      { id: 'synth_romantic_1', title: 'Golden Hour Piano', artist: 'MoodReel Studio', bpm: 74, variant: 0 },
      { id: 'synth_romantic_2', title: 'Velvet Horizon', artist: 'MoodReel Studio', bpm: 68, variant: 1 },
      { id: 'synth_romantic_3', title: 'Candlelight Waltz', artist: 'MoodReel Studio', bpm: 80, variant: 2 },
      { id: 'synth_romantic_4', title: 'Warm Embrace', artist: 'MoodReel Studio', bpm: 72, variant: 3 },
    ],
  },

  happy: {
    id: 'happy',
    name: 'Happy',
    emoji: '☀️',
    tagline: 'Bright colors, upbeat rhythm, playful slides',
    accent: '#f59e0b',
    slideDurationRange: [2.4, 3.6],
    transitionDuration: 0.55,
    transitions: ['slide-left', 'slide-right', 'crossfade', 'zoom-pop'],
    motions: ['ken-burns-in', 'pan-left', 'pan-right', 'gentle-tilt'],
    colorFilter: 'saturate(1.22) brightness(1.05) contrast(1.04)',
    vignette: 0.14,
    shakeIntensity: 0,
    paceLabel: 'Upbeat (2.4–3.6s / photo)',
    tags: ['Vibrant', 'Playful Slide', 'Upbeat Rhythm'],
    searchQuery: '(happy OR upbeat OR sunny OR joyful OR pop OR cheerful OR funk)',
    synthPresets: [
      { id: 'synth_happy_1', title: 'Sunlit Groove', artist: 'MoodReel Studio', bpm: 116, variant: 0 },
      { id: 'synth_happy_2', title: 'Weekend Spark', artist: 'MoodReel Studio', bpm: 122, variant: 1 },
      { id: 'synth_happy_3', title: 'Bright Morning Pop', artist: 'MoodReel Studio', bpm: 110, variant: 2 },
      { id: 'synth_happy_4', title: 'Summer Bounce', artist: 'MoodReel Studio', bpm: 126, variant: 3 },
    ],
  },

  action: {
    id: 'action',
    name: 'Action',
    emoji: '⚡',
    tagline: 'Fast kinetic cuts, whip-pans, punchy contrast',
    accent: '#2563eb',
    slideDurationRange: [1.5, 2.4],
    transitionDuration: 0.32,
    transitions: ['whip-left', 'whip-right', 'zoom-punch', 'flash-cut'],
    motions: ['fast-zoom-in', 'fast-zoom-out', 'dynamic-pan', 'micro-shake'],
    colorFilter: 'contrast(1.16) saturate(1.15) brightness(1.02)',
    vignette: 0.28,
    shakeIntensity: 0.35,
    paceLabel: 'Fast (1.5–2.4s / photo)',
    tags: ['Whip-Pan', 'Punchy Contrast', 'Kinetic Zoom'],
    searchQuery: '(action OR electronic OR rock OR energetic OR synthwave OR driving OR electro)',
    synthPresets: [
      { id: 'synth_action_1', title: 'Velocity Drive', artist: 'MoodReel Studio', bpm: 132, variant: 0 },
      { id: 'synth_action_2', title: 'Neon Chase', artist: 'MoodReel Studio', bpm: 138, variant: 1 },
      { id: 'synth_action_3', title: 'Turbo Drift', artist: 'MoodReel Studio', bpm: 128, variant: 2 },
      { id: 'synth_action_4', title: 'Apex Runner', artist: 'MoodReel Studio', bpm: 140, variant: 3 },
    ],
  },

  intense: {
    id: 'intense',
    name: 'Intense / Raw',
    emoji: '🔥',
    tagline: 'Hard flashes, camera shake, gritty dark energy',
    accent: '#dc2626',
    slideDurationRange: [1.1, 1.9],
    transitionDuration: 0.24,
    transitions: ['flash-cut', 'glitch-cut', 'zoom-punch', 'dip-black'],
    motions: ['impact-shake', 'fast-zoom-in', 'rapid-pan'],
    colorFilter: 'contrast(1.28) saturate(0.88) brightness(0.95)',
    vignette: 0.52,
    shakeIntensity: 0.85,
    paceLabel: 'Rapid (1.1–1.9s / photo)',
    tags: ['Flash Cut', 'Camera Shake', 'Gritty Dark'],
    searchQuery: '(dark OR industrial OR metal OR intense OR epic OR aggressive OR drum)',
    synthPresets: [
      { id: 'synth_intense_1', title: 'Iron Pulse', artist: 'MoodReel Studio', bpm: 142, variant: 0 },
      { id: 'synth_intense_2', title: 'Storm Breaker', artist: 'MoodReel Studio', bpm: 148, variant: 1 },
      { id: 'synth_intense_3', title: 'Riot Ignition', artist: 'MoodReel Studio', bpm: 136, variant: 2 },
      { id: 'synth_intense_4', title: 'Crimson Impact', artist: 'MoodReel Studio', bpm: 152, variant: 3 },
    ],
  },

  nostalgic: {
    id: 'nostalgic',
    name: 'Nostalgic',
    emoji: '🎞️',
    tagline: 'Warm vintage tint, film-fade pacing, dreamy drift',
    accent: '#d97706',
    slideDurationRange: [3.2, 4.6],
    transitionDuration: 0.8,
    transitions: ['crossfade', 'dip-black', 'soft-zoom'],
    motions: ['ken-burns-out-slow', 'pan-gentle', 'ken-burns-in-slow'],
    colorFilter: 'sepia(0.28) contrast(1.04) saturate(0.92) brightness(1.01)',
    vignette: 0.42,
    shakeIntensity: 0,
    paceLabel: 'Measured (3.2–4.6s / photo)',
    tags: ['Vintage Film', 'Fade to Black', 'Warm Sepia'],
    searchQuery: '(nostalgic OR lofi OR vintage OR acoustic OR folk OR memories OR retro)',
    synthPresets: [
      { id: 'synth_nostalgic_1', title: 'Polaroid Echoes', artist: 'MoodReel Studio', bpm: 84, variant: 0 },
      { id: 'synth_nostalgic_2', title: 'Cassette Afternoon', artist: 'MoodReel Studio', bpm: 78, variant: 1 },
      { id: 'synth_nostalgic_3', title: 'Super-8 Memories', artist: 'MoodReel Studio', bpm: 88, variant: 2 },
      { id: 'synth_nostalgic_4', title: 'Dusty Vinyl', artist: 'MoodReel Studio', bpm: 76, variant: 3 },
    ],
  },

  chill: {
    id: 'chill',
    name: 'Chill',
    emoji: '🌊',
    tagline: 'Calm ambient glides, cool tones, smooth fades',
    accent: '#0891b2',
    slideDurationRange: [3.4, 4.8],
    transitionDuration: 0.85,
    transitions: ['crossfade', 'soft-zoom', 'slide-left'],
    motions: ['pan-gentle', 'ken-burns-in-slow', 'ken-burns-out-slow'],
    colorFilter: 'saturate(0.96) contrast(1.02) hue-rotate(-6deg) brightness(1.01)',
    vignette: 0.22,
    shakeIntensity: 0,
    paceLabel: 'Relaxed (3.4–4.8s / photo)',
    tags: ['Cool Ambient', 'Smooth Glide', 'Crossfade'],
    searchQuery: '(chill OR ambient OR downtempo OR chillout OR relax OR lounge OR dub)',
    synthPresets: [
      { id: 'synth_chill_1', title: 'Midnight Tide', artist: 'MoodReel Studio', bpm: 90, variant: 0 },
      { id: 'synth_chill_2', title: 'Cloud Drift', artist: 'MoodReel Studio', bpm: 82, variant: 1 },
      { id: 'synth_chill_3', title: 'Deep Lagoon', artist: 'MoodReel Studio', bpm: 86, variant: 2 },
      { id: 'synth_chill_4', title: 'Quiet Horizon', artist: 'MoodReel Studio', bpm: 78, variant: 3 },
    ],
  },
};

export const MOOD_LIST = Object.values(MOOD_PROFILES);

export function getMoodProfile(moodId) {
  return MOOD_PROFILES[moodId] || MOOD_PROFILES.happy;
}

/* ==========================================================================
   Director Plan Estimator
   ========================================================================== */

export function buildDirectorPlan(state = getState()) {
  const mood = getMoodProfile(state.mood);
  const rng = createSeededRng(state.seed);
  const maxClip = Number(state.videoSettings?.maxClipDuration) || 8;
  const [minPhotoDur, maxPhotoDur] = mood.slideDurationRange;

  const itemsPlan = [];
  let totalDuration = 0;

  for (let i = 0; i < state.media.length; i += 1) {
    const item = state.media[i];
    let duration;

    if (item.type === 'video') {
      const rawDur = item.duration > 0 ? item.duration : 4;
      duration = maxClip > 0 ? Math.min(rawDur, maxClip) : rawDur;
      duration = Math.max(1, duration);
    } else if (item.customDuration && item.customDuration > 0) {
      duration = item.customDuration;
    } else {
      const span = maxPhotoDur - minPhotoDur;
      duration = Math.round((minPhotoDur + rng() * span) * 10) / 10;
    }

    const transition =
      i === 0 ? 'fade-in' : pickRandom(mood.transitions, rng);
    const motion = pickRandom(mood.motions, rng);
    const zoomAmount = 1.06 + rng() * 0.1;

    itemsPlan.push({
      id: item.id,
      type: item.type,
      duration,
      transition,
      motion,
      zoomAmount,
    });

    totalDuration += duration;
    if (i > 0) {
      totalDuration -= Math.min(mood.transitionDuration * 0.5, duration * 0.25);
    }
  }

  return {
    mood,
    seed: state.seed,
    totalDuration: Math.max(0, Math.round(totalDuration * 10) / 10),
    items: itemsPlan,
  };
}

/* ==========================================================================
   Retry-Safe Online Royalty-Free Music Discovery (Internet Archive)
   ========================================================================== */

const onlineCache = new Map(); // cacheKey -> { tracks: Track[], nextPage: number }
let activeOnlineSearchController = null;

const METADATA_CONCURRENCY = 3;
const TARGET_TRACKS_PER_BATCH = 12;
const MAX_TRACKS_PER_RELEASE = 3;

function buildOnlineCacheKey(moodId, keyword = '') {
  return `${moodId}::${keyword.trim().toLowerCase()}`;
}

export function getCachedOnlineTracks(moodId, keyword = '') {
  const entry = onlineCache.get(buildOnlineCacheKey(moodId, keyword));
  return entry ? entry.tracks : [];
}

function sleep(ms, signal = null) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = window.setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      window.clearTimeout(timer);
      resolve();
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

function fetchWithTimeout(url, timeoutMs = 12000, parentSignal = null) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      window.clearTimeout(timer);
      controller.abort();
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }

  return fetch(url, { signal: controller.signal }).finally(() => {
    window.clearTimeout(timer);
    if (parentSignal) {
      parentSignal.removeEventListener('abort', onParentAbort);
    }
  });
}

async function fetchJsonWithRetry(
  url,
  { timeoutMs = 12000, retries = 2, signal = null } = {}
) {
  let lastError = null;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (signal?.aborted) {
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    try {
      const res = await fetchWithTimeout(url, timeoutMs, signal);
      if (res.ok) {
        return await res.json();
      }

      const retryable = res.status === 429 || res.status >= 500;
      lastError = new Error(`HTTP ${res.status}`);
      if (!retryable || attempt === retries) {
        throw lastError;
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      lastError = err;
      if (attempt === retries) throw err;
    }

    await sleep(550 * (attempt + 1), signal);
  }

  throw lastError || new Error('Request failed');
}

function parseArchiveDuration(raw) {
  if (!raw) return 0;
  if (typeof raw === 'number') return raw;
  const str = String(raw).trim();
  if (/^\d+(\.\d+)?$/.test(str)) return parseFloat(str);
  const parts = str.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function sanitizeSearchKeyword(raw) {
  return String(raw || '')
    .replace(/[^\w\s-]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4)
    .join(' AND ');
}

function pickBestMp3FilesFromRelease(files, maxPerRelease = MAX_TRACKS_PER_RELEASE) {
  if (!Array.isArray(files)) return [];

  const candidates = files.filter((f) => {
    if (!f?.name || !/\.mp3$/i.test(f.name)) return false;
    if (f.private === 'true' || f.private === true) return false;
    if (/_64kb\.mp3$|_vbr\.m3u|sample|preview|excerpt/i.test(f.name)) return false;
    if (f.format && /64kbps/i.test(String(f.format))) return false;

    const size = Number(f.size);
    if (Number.isFinite(size) && size > 0 && (size < 180_000 || size > 35_000_000)) {
      return false;
    }
    return true;
  });

  if (candidates.length === 0) return [];

  const seenBases = new Set();
  const unique = [];
  for (const f of candidates) {
    const base = f.name
      .replace(/^.*\//, '')
      .replace(/\.mp3$/i, '')
      .toLowerCase();
    if (seenBases.has(base)) continue;
    seenBases.add(base);
    unique.push(f);
  }

  // Prefer normal song lengths (20s to 8 min) and standard VBR/high-bitrate MP3 files
  unique.sort((a, b) => {
    const da = parseArchiveDuration(a.length);
    const db = parseArchiveDuration(b.length);
    const aGoodDur = da >= 20 && da <= 480 ? 2 : 0;
    const bGoodDur = db >= 20 && db <= 480 ? 2 : 0;
    const aVbr = /vbr mp3/i.test(String(a.format || '')) ? 1 : 0;
    const bVbr = /vbr mp3/i.test(String(b.format || '')) ? 1 : 0;
    return bGoodDur + bVbr - (aGoodDur + aVbr);
  });

  return unique.slice(0, maxPerRelease);
}

async function queryArchiveDocs(topicClause, page, signal, { strictMusicFilter = true } = {}) {
  const collectionClause = strictMusicFilter
    ? '(collection:netlabels OR collection:opensource_audio)'
    : '(collection:netlabels OR collection:opensource_audio OR collection:audio_music)';
  const formatClause = strictMusicFilter ? ' AND format:"VBR MP3"' : '';
  const excludeClause = strictMusicFilter
    ? ' AND NOT subject:(podcast OR audiobook OR speech OR lecture OR sermon OR interview)'
    : '';

  const query =
    `mediatype:audio AND ${collectionClause} AND ${topicClause}` +
    `${formatClause}${excludeClause} AND NOT access-restricted-item:true`;

  const searchUrl =
    `https://archive.org/advancedsearch.php?q=${encodeURIComponent(query)}` +
    `&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=licenseurl` +
    `&sort[]=downloads+desc&rows=25&page=${page}&output=json`;

  const data = await fetchJsonWithRetry(searchUrl, {
    timeoutMs: 12000,
    retries: 2,
    signal,
  });
  return data?.response?.docs || [];
}

/**
 * Fetches royalty-free tracks from Internet Archive with automatic retries and controlled concurrency.
 */
export async function fetchOnlineTracksForMood(
  moodId,
  { keyword = '', append = false, forceRefresh = false } = {}
) {
  const mood = getMoodProfile(moodId);
  const cleanKw = sanitizeSearchKeyword(keyword);
  const cacheKey = buildOnlineCacheKey(mood.id, cleanKw);
  const existingEntry = onlineCache.get(cacheKey);

  if (!append && !forceRefresh && existingEntry && existingEntry.tracks.length > 0) {
    return {
      tracks: existingEntry.tracks,
      addedCount: 0,
      hasMore: true,
      error: null,
      aborted: false,
    };
  }

  if (activeOnlineSearchController) {
    activeOnlineSearchController.abort();
  }
  const searchController = new AbortController();
  activeOnlineSearchController = searchController;
  const { signal } = searchController;

  const page = append
    ? (existingEntry?.nextPage || 2)
    : forceRefresh
      ? ((existingEntry?.nextPage || 1) % 8) + 1
      : 1;

  try {
    const topicClause = cleanKw ? `(${cleanKw})` : mood.searchQuery;
    let docs = [];

    try {
      docs = await queryArchiveDocs(topicClause, page, signal, { strictMusicFilter: true });
    } catch (firstErr) {
      if (signal.aborted) throw firstErr;
      // Retry with a simpler query if strict filters timed out or returned a server error
      docs = await queryArchiveDocs(topicClause, page, signal, { strictMusicFilter: false });
    }

    if (docs.length === 0 && !signal.aborted) {
      docs = await queryArchiveDocs(topicClause, page, signal, { strictMusicFilter: false });
    }

    if (signal.aborted) {
      return { tracks: [], addedCount: 0, hasMore: true, error: null, aborted: true };
    }

    if (docs.length === 0) {
      return {
        tracks: existingEntry?.tracks || [],
        addedCount: 0,
        hasMore: false,
        error: cleanKw
          ? `No free tracks matched "${keyword}". Try another keyword or clear the search.`
          : 'No more online tracks found for this mood.',
        aborted: false,
      };
    }

    const orderedDocs = forceRefresh
      ? [...docs].sort(() => Math.random() - 0.5)
      : docs;

    const baseTracks = append && existingEntry ? existingEntry.tracks : [];
    const seenIds = new Set(baseTracks.map((t) => t.id));
    const uniqueNew = [];

    let docCursor = 0;
    let metaSuccessCount = 0;
    let metaFailCount = 0;

    async function metadataWorker() {
      while (
        docCursor < orderedDocs.length &&
        uniqueNew.length < TARGET_TRACKS_PER_BATCH &&
        !signal.aborted
      ) {
        const idx = docCursor;
        docCursor += 1;
        const doc = orderedDocs[idx];
        if (!doc?.identifier) continue;

        try {
          const metaUrl = `https://archive.org/metadata/${encodeURIComponent(doc.identifier)}/files`;
          const metaJson = await fetchJsonWithRetry(metaUrl, {
            timeoutMs: 10000,
            retries: 1,
            signal,
          });
          metaSuccessCount += 1;

          const files = metaJson?.result || [];
          const pickedFiles = pickBestMp3FilesFromRelease(files, MAX_TRACKS_PER_RELEASE);
          if (pickedFiles.length === 0) continue;

          const artist = Array.isArray(doc.creator)
            ? doc.creator[0]
            : doc.creator || 'Creative Commons Artist';

          for (const mp3 of pickedFiles) {
            if (uniqueNew.length >= TARGET_TRACKS_PER_BATCH) break;

            const cleanPath = mp3.name.replace(/^\/+/, '');
            const id = `ia_${doc.identifier}_${cleanPath}`;
            if (seenIds.has(id)) continue;
            seenIds.add(id);

            const fallbackName = cleanPath
              .replace(/^.*\//, '')
              .replace(/\.mp3$/i, '')
              .replace(/^\d+[\s._-]+/, '');
            const cleanTitle = (mp3.title || fallbackName || doc.title || 'Untitled Track')
              .replace(/_/g, ' ')
              .trim();
            const duration = parseArchiveDuration(mp3.length);

            uniqueNew.push({
              id,
              title: cleanTitle.slice(0, 64),
              artist: String(artist).slice(0, 42),
              mood: mood.id,
              source: 'online',
              provider: 'Internet Archive (CC)',
              license: doc.licenseurl ? 'Creative Commons' : 'Open Audio Archive',
              duration: duration > 0 ? Math.round(duration) : null,
              url: `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${cleanPath
                .split('/')
                .map(encodeURIComponent)
                .join('/')}`,
              file: null,
              objectUrl: null,
            });
          }
        } catch {
          if (!signal.aborted) metaFailCount += 1;
        }
      }
    }

    const workerCount = Math.min(METADATA_CONCURRENCY, orderedDocs.length);
    await Promise.all(Array.from({ length: workerCount }, () => metadataWorker()));

    if (signal.aborted) {
      return { tracks: [], addedCount: 0, hasMore: true, error: null, aborted: true };
    }

    const merged = [...baseTracks, ...uniqueNew];
    // Always advance nextPage when docs were returned so clicking "Load More" never loops on an empty page
    onlineCache.set(cacheKey, {
      tracks: merged,
      nextPage: page + 1,
    });

    let errorMessage = null;
    if (merged.length === 0) {
      errorMessage =
        metaFailCount > 0 && metaSuccessCount === 0
          ? 'Internet Archive took too long to respond. Click "Try Again" or use Built-in Mood Synth.'
          : 'Could not resolve playable MP3 streams on this page. Click "Try Again" or use Built-in Mood Synth.';
    }

    return {
      tracks: merged,
      addedCount: uniqueNew.length,
      hasMore: docs.length >= 12,
      error: errorMessage,
      aborted: false,
    };
  } catch (err) {
    if (signal.aborted) {
      return { tracks: [], addedCount: 0, hasMore: true, error: null, aborted: true };
    }
    return {
      tracks: existingEntry?.tracks || [],
      addedCount: 0,
      hasMore: true,
      error:
        err.name === 'AbortError'
          ? 'Online music catalog timed out. Click "Try Again" or use Built-in Mood Synth.'
          : 'Internet Archive is temporarily busy or unreachable. Click "Try Again" or use Built-in Mood Synth.',
      aborted: false,
    };
  } finally {
    if (activeOnlineSearchController === searchController) {
      activeOnlineSearchController = null;
    }
  }
}

/* ==========================================================================
   Built-in Web Audio Procedural Mood Synth (4 Presets/Mood + Infinite Composer)
   ========================================================================== */

const synthTrackCache = new Map();
const customSynthListByMood = new Map();
let customSynthCounter = 0;

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function encodeAudioBufferToWavBlob(buffer) {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const outBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(outBuffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels = [];
  for (let c = 0; c < numChannels; c += 1) {
    channels.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i += 1) {
    for (let c = 0; c < numChannels; c += 1) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([outBuffer], { type: 'audio/wav' });
}

function scheduleSynthVoice(
  ctx,
  dest,
  { freq, start, duration, type = 'sine', gain = 0.12, attack = 0.02, cutoff = 2200 }
) {
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const env = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(cutoff, start);

  env.gain.setValueAtTime(0.0001, start);
  env.gain.linearRampToValueAtTime(gain, start + Math.min(attack, duration * 0.4));
  env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(filter);
  filter.connect(env);
  env.connect(dest);

  osc.start(start);
  osc.stop(start + duration + 0.03);
}

function scheduleKick(ctx, dest, start, punch = 0.32, startFreq = 135) {
  const osc = ctx.createOscillator();
  const env = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(startFreq, start);
  osc.frequency.exponentialRampToValueAtTime(38, start + 0.14);

  env.gain.setValueAtTime(punch, start);
  env.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);

  osc.connect(env);
  env.connect(dest);
  osc.start(start);
  osc.stop(start + 0.24);
}

function scheduleNoiseHit(
  ctx,
  dest,
  noiseBuffer,
  start,
  { duration = 0.09, gain = 0.12, highpass = 1800 }
) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.setValueAtTime(highpass, start);

  const env = ctx.createGain();
  env.gain.setValueAtTime(gain, start);
  env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  src.connect(filter);
  filter.connect(env);
  env.connect(dest);

  src.start(start);
  src.stop(start + duration + 0.02);
}

function createNoiseBuffer(ctx, rng) {
  const length = Math.floor(ctx.sampleRate * 0.25);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = rng() * 2 - 1;
  }
  return buffer;
}

const SYNTH_RECIPES = {
  romantic: {
    progressions: [
      [[53, 57, 60, 64], [50, 53, 57, 60], [46, 50, 53, 57], [48, 52, 55, 60]],
      [[57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 67], [52, 55, 59, 64]],
    ],
    padType: 'triangle',
    leadType: 'sine',
    padCutoff: 1100,
    drums: 'none',
    arpeggio: 'gentle',
  },
  happy: {
    progressions: [
      [[60, 64, 67, 72], [55, 59, 62, 67], [57, 60, 64, 69], [53, 57, 60, 65]],
      [[57, 61, 64, 69], [59, 63, 66, 71], [61, 64, 68, 73], [54, 57, 61, 66]],
    ],
    padType: 'triangle',
    leadType: 'triangle',
    padCutoff: 2400,
    drums: 'upbeat',
    arpeggio: 'bouncy',
  },
  action: {
    progressions: [
      [[45, 52, 57, 60], [41, 48, 53, 57], [43, 50, 55, 59], [40, 47, 52, 55]],
      [[48, 55, 60, 63], [46, 53, 58, 62], [44, 51, 56, 60], [43, 50, 55, 59]],
    ],
    padType: 'sawtooth',
    leadType: 'sawtooth',
    padCutoff: 1550,
    drums: 'driving',
    arpeggio: 'pulse',
  },
  intense: {
    progressions: [
      [[40, 47, 52, 53], [41, 48, 53, 55], [38, 45, 50, 53], [40, 47, 51, 55]],
      [[42, 49, 54, 55], [43, 50, 55, 57], [40, 47, 52, 55], [42, 49, 53, 57]],
    ],
    padType: 'sawtooth',
    leadType: 'square',
    padCutoff: 1250,
    drums: 'heavy',
    arpeggio: 'aggressive',
  },
  nostalgic: {
    progressions: [
      [[55, 59, 62, 66], [52, 55, 59, 62], [48, 52, 55, 59], [50, 54, 57, 60]],
      [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]],
    ],
    padType: 'sine',
    leadType: 'triangle',
    padCutoff: 950,
    drums: 'lofi',
    arpeggio: 'gentle',
  },
  chill: {
    progressions: [
      [[50, 53, 57, 60], [48, 52, 55, 59], [46, 50, 53, 57], [45, 48, 52, 55]],
      [[52, 55, 59, 62], [48, 52, 55, 59], [50, 53, 57, 60], [47, 50, 54, 57]],
    ],
    padType: 'sine',
    leadType: 'sine',
    padCutoff: 1050,
    drums: 'soft',
    arpeggio: 'sparse',
  },
};

function buildSynthMetaObject(moodId, preset) {
  const cached = synthTrackCache.get(preset.id);
  return {
    id: preset.id,
    title: preset.title,
    artist: preset.artist,
    mood: moodId,
    bpm: preset.bpm,
    variant: preset.variant,
    customSeed: preset.customSeed || null,
    source: 'synth',
    provider: 'Built-in Studio Synth',
    license: 'Royalty-Free (Generated Locally)',
    duration: 24,
    url: cached?.objectUrl || null,
    objectUrl: cached?.objectUrl || null,
    blob: cached?.track?.blob || null,
    file: null,
  };
}

export function getSynthTrackMetaList(moodId) {
  const mood = getMoodProfile(moodId);
  const base = mood.synthPresets.map((p) => buildSynthMetaObject(mood.id, p));
  const extras = (customSynthListByMood.get(mood.id) || []).map((p) =>
    buildSynthMetaObject(mood.id, p)
  );
  return [...base, ...extras];
}

export function createCustomSynthVariant(moodId) {
  const mood = getMoodProfile(moodId);
  customSynthCounter += 1;
  const seed = Math.floor(Math.random() * 1_000_000);
  const rng = createSeededRng(seed);
  const basePreset = mood.synthPresets[Math.floor(rng() * mood.synthPresets.length)];
  const bpmJitter = Math.round((rng() - 0.5) * 14);

  const meta = {
    id: `synth_gen_${mood.id}_${Date.now()}_${customSynthCounter}`,
    title: `${mood.name} Composition #${customSynthCounter}`,
    artist: 'MoodReel Procedural Composer',
    bpm: Math.max(64, Math.min(158, basePreset.bpm + bpmJitter)),
    variant: Math.floor(rng() * 6),
    customSeed: seed,
  };

  const list = customSynthListByMood.get(mood.id) || [];
  customSynthListByMood.set(mood.id, [meta, ...list].slice(0, 8));
  return buildSynthMetaObject(mood.id, meta);
}

export async function generateSynthTrack(trackMeta) {
  if (synthTrackCache.has(trackMeta.id)) {
    return synthTrackCache.get(trackMeta.id).track;
  }

  const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OfflineCtx) {
    throw new Error('Web Audio OfflineAudioContext is not supported in this browser.');
  }

  const sampleRate = 32000;
  const durationSec = trackMeta.duration || 24;
  const ctx = new OfflineCtx(2, Math.floor(sampleRate * durationSec), sampleRate);

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.001, 0);
  master.gain.linearRampToValueAtTime(0.85, 0.8);
  master.gain.setValueAtTime(0.85, Math.max(1, durationSec - 1.5));
  master.gain.linearRampToValueAtTime(0.001, durationSec);
  master.connect(ctx.destination);

  const recipe = SYNTH_RECIPES[trackMeta.mood] || SYNTH_RECIPES.happy;
  const bpm = trackMeta.bpm || 100;
  const beatDur = 60 / bpm;
  const barDur = beatDur * 4;
  const totalBars = Math.ceil(durationSec / barDur);
  const variant = Number(trackMeta.variant) || 0;
  const transposeSteps = [0, 2, -2, 3, -3, 5];
  const transpose = transposeSteps[variant % transposeSteps.length];
  const progression =
    recipe.progressions[variant % recipe.progressions.length] || recipe.progressions[0];

  const seedNum =
    trackMeta.customSeed ||
    trackMeta.mood.charCodeAt(0) * 997 + (variant + 1) * 131;
  const rng = createSeededRng(seedNum);
  const noiseBuffer = createNoiseBuffer(ctx, rng);

  const leadOctaveShift = variant % 3 === 2 ? 0 : 12;
  const cutoffFactor = 0.85 + (variant % 4) * 0.14;

  for (let bar = 0; bar < totalBars; bar += 1) {
    const barStart = bar * barDur;
    if (barStart >= durationSec) break;

    const chord = progression[bar % progression.length].map((n) => n + transpose);

    chord.forEach((midiNote, idx) => {
      scheduleSynthVoice(ctx, master, {
        freq: midiToFreq(midiNote),
        start: barStart,
        duration: barDur * 0.96,
        type: recipe.padType,
        gain: idx === 0 ? 0.085 : 0.055,
        attack: recipe.drums === 'heavy' ? 0.03 : 0.25,
        cutoff: recipe.padCutoff * cutoffFactor,
      });
    });

    const bassMidi = chord[0] - 12;
    if (recipe.arpeggio === 'pulse' || recipe.arpeggio === 'aggressive') {
      const steps = 8;
      const stepDur = barDur / steps;
      for (let s = 0; s < steps; s += 1) {
        const t = barStart + s * stepDur;
        if (t >= durationSec) break;
        const octavePop = variant % 2 === 1 && s % 2 === 1 ? 12 : 0;
        const gritStep = s % 4 === 3 && recipe.arpeggio === 'aggressive' ? 1 : 0;
        scheduleSynthVoice(ctx, master, {
          freq: midiToFreq(bassMidi + gritStep + octavePop),
          start: t,
          duration: stepDur * 0.78,
          type: 'sawtooth',
          gain: recipe.arpeggio === 'aggressive' ? 0.13 : 0.1,
          attack: 0.008,
          cutoff: recipe.arpeggio === 'aggressive' ? 680 : 540,
        });
      }
    } else {
      scheduleSynthVoice(ctx, master, {
        freq: midiToFreq(bassMidi),
        start: barStart,
        duration: barDur * 0.92,
        type: 'sine',
        gain: 0.13,
        attack: 0.05,
        cutoff: 420,
      });
    }

    const arpSteps =
      recipe.arpeggio === 'sparse' ? 4 : recipe.arpeggio === 'gentle' ? 4 : 8;
    const arpStepDur = barDur / arpSteps;
    for (let s = 0; s < arpSteps; s += 1) {
      const t = barStart + s * arpStepDur;
      if (t >= durationSec) break;
      if (recipe.arpeggio === 'sparse' && rng() < 0.32) continue;

      const patternIdx =
        recipe.arpeggio === 'bouncy'
          ? [0, 2, 1, 3, 2, 3, 1, 2][(s + variant) % 8]
          : (s + bar + variant) % chord.length;
      const noteMidi = chord[patternIdx] + leadOctaveShift;
      scheduleSynthVoice(ctx, master, {
        freq: midiToFreq(noteMidi),
        start: t,
        duration: arpStepDur * (recipe.arpeggio === 'gentle' ? 1.55 : 0.85),
        type: recipe.leadType,
        gain: recipe.arpeggio === 'aggressive' ? 0.075 : 0.06,
        attack: 0.012,
        cutoff: recipe.padCutoff * 1.45,
      });
    }

    if (recipe.drums !== 'none') {
      for (let beat = 0; beat < 4; beat += 1) {
        const beatTime = barStart + beat * beatDur;
        if (beatTime >= durationSec) break;

        if (recipe.drums === 'driving' || recipe.drums === 'heavy') {
          scheduleKick(
            ctx,
            master,
            beatTime,
            recipe.drums === 'heavy' ? 0.38 : 0.28,
            recipe.drums === 'heavy' ? 155 : 130
          );
          if (beat === 1 || beat === 3) {
            scheduleNoiseHit(ctx, master, noiseBuffer, beatTime, {
              duration: 0.13,
              gain: recipe.drums === 'heavy' ? 0.16 : 0.11,
              highpass: 1100,
            });
          }
          if (beatTime + beatDur * 0.5 < durationSec) {
            scheduleNoiseHit(ctx, master, noiseBuffer, beatTime + beatDur * 0.5, {
              duration: 0.045,
              gain: 0.06,
              highpass: 4500,
            });
          }
        } else if (recipe.drums === 'upbeat') {
          if (beat === 0 || beat === 2 || (variant % 2 === 1 && beat === 3)) {
            scheduleKick(ctx, master, beatTime, 0.22, 120);
          }
          if (beat === 1 || beat === 3) {
            scheduleNoiseHit(ctx, master, noiseBuffer, beatTime, {
              duration: 0.08,
              gain: 0.08,
              highpass: 1900,
            });
          }
          if (beatTime + beatDur * 0.5 < durationSec) {
            scheduleNoiseHit(ctx, master, noiseBuffer, beatTime + beatDur * 0.5, {
              duration: 0.035,
              gain: 0.04,
              highpass: 5200,
            });
          }
        } else if (recipe.drums === 'lofi' || recipe.drums === 'soft') {
          if (beat === 0) scheduleKick(ctx, master, beatTime, 0.16, 95);
          if (beat === 2 && recipe.drums === 'lofi') {
            scheduleNoiseHit(ctx, master, noiseBuffer, beatTime, {
              duration: 0.07,
              gain: 0.055,
              highpass: 1600,
            });
          }
        }
      }
    }
  }

  const renderedBuffer = await ctx.startRendering();
  const wavBlob = encodeAudioBufferToWavBlob(renderedBuffer);
  const objectUrl = URL.createObjectURL(wavBlob);

  const readyTrack = {
    ...trackMeta,
    url: objectUrl,
    objectUrl,
    blob: wavBlob,
  };

  synthTrackCache.set(trackMeta.id, { track: readyTrack, objectUrl });
  return readyTrack;
}

/* ==========================================================================
   Custom Local Audio File Loader, Remix Track Picker & State Helpers
   ========================================================================== */

export function createCustomAudioTrack(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('No audio file provided.'));
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const audio = document.createElement('audio');
    audio.preload = 'metadata';

    const finish = (duration) => {
      audio.onloadedmetadata = null;
      audio.onerror = null;
      resolve({
        id: `custom_${Date.now()}`,
        title: file.name.replace(/\.[^.]+$/, ''),
        artist: 'Your Local Audio File',
        mood: getState().mood,
        source: 'custom',
        provider: 'Local File',
        license: 'User Provided',
        duration: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : null,
        url: objectUrl,
        objectUrl,
        file,
      });
    };

    audio.onloadedmetadata = () => finish(audio.duration);
    audio.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Unsupported or unreadable audio file.'));
    };
    audio.src = objectUrl;
  });
}

export function pickRemixTrack(state = getState()) {
  const current = state.audioTrack;
  if (current && (current.source === 'custom' || current.source === 'none')) {
    return current;
  }

  const moodId = state.mood;
  const cachedOnline = getCachedOnlineTracks(moodId, '');
  const synthList = getSynthTrackMetaList(moodId);

  const preferredPool =
    current?.source === 'online' && cachedOnline.length > 1
      ? cachedOnline
      : [...cachedOnline, ...synthList];

  const alternatives = preferredPool.filter((t) => t.id !== current?.id);
  if (alternatives.length === 0) {
    return createCustomSynthVariant(moodId);
  }

  const chosen = alternatives[Math.floor(Math.random() * alternatives.length)];
  selectAudioTrack(chosen);
  return chosen;
}

export function selectMood(moodId) {
  if (!MOOD_PROFILES[moodId]) return;
  const state = getState();
  const prevTrack = state.audioTrack;

  const shouldKeepTrack =
    prevTrack && (prevTrack.source === 'custom' || prevTrack.source === 'none');

  invalidateExport();
  setState({
    mood: moodId,
    audioTrack: shouldKeepTrack ? prevTrack : null,
  });
}

export function selectAudioTrack(track) {
  const prev = getState().audioTrack;
  if (
    prev &&
    prev.source === 'custom' &&
    prev.objectUrl &&
    prev.objectUrl !== track?.objectUrl
  ) {
    URL.revokeObjectURL(prev.objectUrl);
  }

  invalidateExport();
  setState({ audioTrack: track });
}

export function clearSynthCache() {
  for (const entry of synthTrackCache.values()) {
    if (entry.objectUrl) URL.revokeObjectURL(entry.objectUrl);
  }
  synthTrackCache.clear();
  customSynthListByMood.clear();
}