/**
 * MoodReel Mood Engine & Audio Hub
 * Defines mood director profiles, seeded procedural randomness,
 * online Creative Commons track discovery (Internet Archive),
 * and an offline Web Audio procedural music synthesizer (guaranteed CORS-free fallback).
 */

import { getState, setState, invalidateExport } from './state.js';

/* ==========================================================================
   Seeded PRNG (Shared by Step 3 preview & Iteration 4 video renderer)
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
    searchQuery: '(romantic OR piano OR acoustic OR love OR ballad)',
    synthPresets: [
      { id: 'synth_romantic_1', title: 'Golden Hour Piano', artist: 'MoodReel Studio', bpm: 74, variant: 0 },
      { id: 'synth_romantic_2', title: 'Velvet Horizon', artist: 'MoodReel Studio', bpm: 68, variant: 1 },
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
    searchQuery: '(happy OR upbeat OR sunny OR joyful OR pop OR cheerful)',
    synthPresets: [
      { id: 'synth_happy_1', title: 'Sunlit Groove', artist: 'MoodReel Studio', bpm: 116, variant: 0 },
      { id: 'synth_happy_2', title: 'Weekend Spark', artist: 'MoodReel Studio', bpm: 122, variant: 1 },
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
    searchQuery: '(action OR electronic OR rock OR energetic OR synthwave OR driving)',
    synthPresets: [
      { id: 'synth_action_1', title: 'Velocity Drive', artist: 'MoodReel Studio', bpm: 132, variant: 0 },
      { id: 'synth_action_2', title: 'Neon Chase', artist: 'MoodReel Studio', bpm: 138, variant: 1 },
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
    searchQuery: '(nostalgic OR lofi OR vintage OR acoustic OR folk OR memories)',
    synthPresets: [
      { id: 'synth_nostalgic_1', title: 'Polaroid Echoes', artist: 'MoodReel Studio', bpm: 84, variant: 0 },
      { id: 'synth_nostalgic_2', title: 'Cassette Afternoon', artist: 'MoodReel Studio', bpm: 78, variant: 1 },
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
    searchQuery: '(chill OR ambient OR downtempo OR chillout OR relax OR lounge)',
    synthPresets: [
      { id: 'synth_chill_1', title: 'Midnight Tide', artist: 'MoodReel Studio', bpm: 90, variant: 0 },
      { id: 'synth_chill_2', title: 'Cloud Drift', artist: 'MoodReel Studio', bpm: 82, variant: 1 },
    ],
  },
};

export const MOOD_LIST = Object.values(MOOD_PROFILES);

export function getMoodProfile(moodId) {
  return MOOD_PROFILES[moodId] || MOOD_PROFILES.happy;
}

/* ==========================================================================
   Director Plan Estimator (Synced with Iteration 4 Renderer)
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
      // Overlap duration for smooth crossfades/transitions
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
   Online Royalty-Free Music Discovery (Internet Archive Open Audio)
   ========================================================================== */

const onlineCache = new Map(); // moodId -> Track[]

function fetchWithTimeout(url, timeoutMs = 6500) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { signal: controller.signal }).finally(() =>
    window.clearTimeout(timer)
  );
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

export async function fetchOnlineTracksForMood(moodId, { forceRefresh = false } = {}) {
  const mood = getMoodProfile(moodId);

  if (!forceRefresh && onlineCache.has(mood.id)) {
    return { tracks: onlineCache.get(mood.id), fromCache: true, error: null };
  }

  try {
    const page = forceRefresh ? Math.floor(Math.random() * 4) + 1 : 1;
    const query = `mediatype:audio AND (collection:netlabels OR collection:opensource_audio) AND ${mood.searchQuery} AND format:"VBR MP3"`;
    const searchUrl =
      `https://archive.org/advancedsearch.php?q=${encodeURIComponent(query)}` +
      `&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=licenseurl` +
      `&sort[]=downloads+desc&rows=10&page=${page}&output=json`;

    const res = await fetchWithTimeout(searchUrl, 7000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const docs = data?.response?.docs || [];

    if (docs.length === 0) {
      return { tracks: [], fromCache: false, error: 'No online tracks found for this mood.' };
    }

    // Shuffle top results slightly on refresh so users get variety
    const candidates = forceRefresh
      ? [...docs].sort(() => Math.random() - 0.5).slice(0, 6)
      : docs.slice(0, 6);

    const fileResults = await Promise.allSettled(
      candidates.map(async (doc) => {
        const metaUrl = `https://archive.org/metadata/${encodeURIComponent(doc.identifier)}/files`;
        const metaRes = await fetchWithTimeout(metaUrl, 5500);
        if (!metaRes.ok) return null;
        const metaJson = await metaRes.json();
        const files = metaJson?.result || [];

        // Pick a reasonably sized MP3 track
        const mp3 = files.find((f) => {
          if (!f?.name || !/\.mp3$/i.test(f.name)) return false;
          if (/sample|preview/i.test(f.name)) return false;
          const size = Number(f.size || 0);
          return size >= 300_000 && size <= 16_000_000;
        });

        if (!mp3) return null;

        const cleanTitle = (mp3.title || doc.title || mp3.name.replace(/\.mp3$/i, ''))
          .replace(/_/g, ' ')
          .trim();
        const artist = Array.isArray(doc.creator)
          ? doc.creator[0]
          : doc.creator || 'Creative Commons Artist';
        const duration = parseArchiveDuration(mp3.length);

        return {
          id: `ia_${doc.identifier}_${mp3.name}`,
          title: cleanTitle.slice(0, 60),
          artist: String(artist).slice(0, 40),
          mood: mood.id,
          source: 'online',
          provider: 'Internet Archive (CC)',
          license: doc.licenseurl ? 'Creative Commons' : 'Open Audio Archive',
          duration: duration > 0 ? Math.round(duration) : null,
          url: `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${encodeURIComponent(mp3.name)}`,
          file: null,
          objectUrl: null,
        };
      })
    );

    const tracks = fileResults
      .filter((r) => r.status === 'fulfilled' && r.value)
      .map((r) => r.value)
      .slice(0, 4);

    if (tracks.length > 0) {
      onlineCache.set(mood.id, tracks);
    }

    return {
      tracks,
      fromCache: false,
      error: tracks.length === 0 ? 'Could not resolve playable MP3 streams right now.' : null,
    };
  } catch (err) {
    return {
      tracks: [],
      fromCache: false,
      error:
        err.name === 'AbortError'
          ? 'Online music catalog timed out. Built-in Mood Synth tracks are ready below.'
          : 'Online music catalog is unreachable right now. Built-in Mood Synth tracks are ready below.',
    };
  }
}

/* ==========================================================================
   Built-in Web Audio Procedural Mood Synth (Zero-CORS, Always Available)
   ========================================================================== */

const synthTrackCache = new Map(); // presetId -> { track, objectUrl }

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
  view.setUint16(20, 1, true); // PCM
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

function scheduleSynthVoice(ctx, dest, { freq, start, duration, type = 'sine', gain = 0.12, attack = 0.02, cutoff = 2200 }) {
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

function scheduleNoiseHit(ctx, dest, noiseBuffer, start, { duration = 0.09, gain = 0.12, highpass = 1800 }) {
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
    chords: [
      [53, 57, 60, 64], // Fmaj7
      [50, 53, 57, 60], // Dm7
      [46, 50, 53, 57], // Bbmaj7
      [48, 52, 55, 60], // C
    ],
    padType: 'triangle',
    leadType: 'sine',
    padCutoff: 1100,
    drums: 'none',
    arpeggio: 'gentle',
  },
  happy: {
    chords: [
      [60, 64, 67, 72], // C
      [55, 59, 62, 67], // G
      [57, 60, 64, 69], // Am
      [53, 57, 60, 65], // F
    ],
    padType: 'triangle',
    leadType: 'triangle',
    padCutoff: 2400,
    drums: 'upbeat',
    arpeggio: 'bouncy',
  },
  action: {
    chords: [
      [45, 52, 57, 60], // Am
      [41, 48, 53, 57], // F
      [43, 50, 55, 59], // G
      [40, 47, 52, 55], // Em
    ],
    padType: 'sawtooth',
    leadType: 'sawtooth',
    padCutoff: 1500,
    drums: 'driving',
    arpeggio: 'pulse',
  },
  intense: {
    chords: [
      [40, 47, 52, 53], // E Phrygian tension
      [41, 48, 53, 55], // F
      [38, 45, 50, 53], // Dm
      [40, 47, 51, 55], // E dark
    ],
    padType: 'sawtooth',
    leadType: 'square',
    padCutoff: 1200,
    drums: 'heavy',
    arpeggio: 'aggressive',
  },
  nostalgic: {
    chords: [
      [55, 59, 62, 66], // Gmaj7
      [52, 55, 59, 62], // Em7
      [48, 52, 55, 59], // Cmaj7
      [50, 54, 57, 60], // D7
    ],
    padType: 'sine',
    leadType: 'triangle',
    padCutoff: 950,
    drums: 'lofi',
    arpeggio: 'gentle',
  },
  chill: {
    chords: [
      [50, 53, 57, 60], // Dm9
      [48, 52, 55, 59], // Cmaj7
      [46, 50, 53, 57], // Bbmaj7
      [45, 48, 52, 55], // Am7
    ],
    padType: 'sine',
    leadType: 'sine',
    padCutoff: 1050,
    drums: 'soft',
    arpeggio: 'sparse',
  },
};

export function getSynthTrackMetaList(moodId) {
  const mood = getMoodProfile(moodId);
  return mood.synthPresets.map((preset) => {
    const cached = synthTrackCache.get(preset.id);
    return {
      id: preset.id,
      title: preset.title,
      artist: preset.artist,
      mood: mood.id,
      bpm: preset.bpm,
      variant: preset.variant,
      source: 'synth',
      provider: 'Built-in Studio Synth',
      license: 'Royalty-Free (Generated Locally)',
      duration: 24,
      url: cached?.objectUrl || null,
      objectUrl: cached?.objectUrl || null,
      file: null,
    };
  });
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
  const transpose = trackMeta.variant === 1 ? 2 : 0;
  const rng = createSeededRng(
    (trackMeta.mood.charCodeAt(0) * 997) + (trackMeta.variant + 1) * 131
  );
  const noiseBuffer = createNoiseBuffer(ctx, rng);

  for (let bar = 0; bar < totalBars; bar += 1) {
    const barStart = bar * barDur;
    if (barStart >= durationSec) break;

    const chord = recipe.chords[bar % recipe.chords.length].map((n) => n + transpose);

    // 1. Warm chord pad
    chord.forEach((midiNote, idx) => {
      scheduleSynthVoice(ctx, master, {
        freq: midiToFreq(midiNote),
        start: barStart,
        duration: barDur * 0.96,
        type: recipe.padType,
        gain: idx === 0 ? 0.085 : 0.055,
        attack: recipe.drums === 'heavy' ? 0.03 : 0.25,
        cutoff: recipe.padCutoff,
      });
    });

    // 2. Bassline
    const bassMidi = chord[0] - 12;
    if (recipe.arpeggio === 'pulse' || recipe.arpeggio === 'aggressive') {
      const steps = 8;
      const stepDur = barDur / steps;
      for (let s = 0; s < steps; s += 1) {
        const t = barStart + s * stepDur;
        if (t >= durationSec) break;
        scheduleSynthVoice(ctx, master, {
          freq: midiToFreq(bassMidi + (s % 4 === 3 && recipe.arpeggio === 'aggressive' ? 1 : 0)),
          start: t,
          duration: stepDur * 0.78,
          type: 'sawtooth',
          gain: recipe.arpeggio === 'aggressive' ? 0.14 : 0.11,
          attack: 0.008,
          cutoff: recipe.arpeggio === 'aggressive' ? 680 : 520,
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
        cutoff: 400,
      });
    }

    // 3. Melodic arpeggio / plucks
    const arpSteps =
      recipe.arpeggio === 'sparse' ? 4 : recipe.arpeggio === 'gentle' ? 4 : 8;
    const arpStepDur = barDur / arpSteps;
    for (let s = 0; s < arpSteps; s += 1) {
      const t = barStart + s * arpStepDur;
      if (t >= durationSec) break;
      if (recipe.arpeggio === 'sparse' && rng() < 0.35) continue;

      const noteIdx =
        recipe.arpeggio === 'bouncy'
          ? [0, 2, 1, 3, 2, 3, 1, 2][s % 8]
          : (s + bar) % chord.length;
      const noteMidi = chord[noteIdx] + 12;
      scheduleSynthVoice(ctx, master, {
        freq: midiToFreq(noteMidi),
        start: t,
        duration: arpStepDur * (recipe.arpeggio === 'gentle' ? 1.5 : 0.85),
        type: recipe.leadType,
        gain: recipe.arpeggio === 'aggressive' ? 0.075 : 0.06,
        attack: 0.012,
        cutoff: recipe.padCutoff * 1.4,
      });
    }

    // 4. Percussion groove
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
          // Offbeat hi-hat
          if (beatTime + beatDur * 0.5 < durationSec) {
            scheduleNoiseHit(ctx, master, noiseBuffer, beatTime + beatDur * 0.5, {
              duration: 0.045,
              gain: 0.06,
              highpass: 4500,
            });
          }
        } else if (recipe.drums === 'upbeat') {
          if (beat === 0 || beat === 2) {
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
   Custom Local Audio File Loader & State Helpers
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

export function selectMood(moodId) {
  if (!MOOD_PROFILES[moodId]) return;
  const state = getState();
  const prevTrack = state.audioTrack;

  // Keep user's custom audio or explicit 'none' choice; otherwise clear mood-bound track so Step 3 auto-picks one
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
  // Clean up previous custom local audio blob URL if replacing it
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
}