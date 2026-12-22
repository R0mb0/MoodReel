/**
 * MoodReel Client-Side Video Rendering Engine
 * Renders photos, video clips, procedural mood animations, transitions,
 * color grading, and synced Web Audio soundtracks directly in the browser.
 *
 * Memory-safe architecture: keeps only the active clip + 1 lookahead clip decoded in RAM.
 * Supports native MP4 (H.264/AAC) recording with automatic WebM fallback via mp4Support.js.
 */

import {
  buildDirectorPlan,
  createSeededRng,
  getSynthTrackMetaList,
  generateSynthTrack,
  getClipOverlap,
} from './moodEngine.js';
import { moodText, t } from './i18n.js';
import {
  createSafeMediaRecorder,
  getExtensionForMimeType,
  getOrderedMimeCandidates,
} from './mp4Support.js';

/* ==========================================================================
   Canvas Geometry & Codec Helpers
   ========================================================================== */

export function getCanvasDimensions(aspectRatio, resolution) {
  const isFullHd = resolution === '1080p';
  switch (aspectRatio) {
    case '9:16':
      return isFullHd ? { width: 1080, height: 1920 } : { width: 720, height: 1280 };
    case '1:1':
      return isFullHd ? { width: 1080, height: 1080 } : { width: 720, height: 720 };
    case '16:9':
    default:
      return isFullHd ? { width: 1920, height: 1080 } : { width: 1280, height: 720 };
  }
}

export function selectSupportedMimeType(hasAudio, preferredFormat = 'mp4') {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error(t('render.errorRecorder'));
  }

  const candidates = getOrderedMimeCandidates(preferredFormat, { hasAudio });
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return '';
}

export function getFileExtensionForMime(mimeType) {
  return getExtensionForMimeType(mimeType);
}

/* ==========================================================================
   Easing & Math Helpers
   ========================================================================== */

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

/* ==========================================================================
   Timeline Builder (Exact Start/End & Transition Overlap Windows)
   ========================================================================== */

function buildRenderTimeline(state) {
  const plan = buildDirectorPlan(state);
  const { mood, items } = plan;
  const mediaById = new Map(state.media.map((m) => [m.id, m]));

  const segments = [];
  let cursor = 0;

  for (let i = 0; i < items.length; i += 1) {
    const itemPlan = items[i];
    const mediaItem = mediaById.get(itemPlan.id);
    if (!mediaItem) continue;

    let overlap = 0;
    if (segments.length > 0) {
      const prev = segments[segments.length - 1];
      overlap = getClipOverlap(mood, prev.duration, itemPlan.duration);
    }

    const startTime = Math.max(0, cursor - overlap);
    const endTime = startTime + itemPlan.duration;

    segments.push({
      index: segments.length,
      mediaItem,
      duration: itemPlan.duration,
      startTime,
      endTime,
      overlapIn: overlap,
      transitionIn: i === 0 ? 'fade-in' : itemPlan.transition,
      motion: itemPlan.motion,
      zoomAmount: itemPlan.zoomAmount,
      rngSeed: (state.seed + (i + 1) * 7919) >>> 0,
    });

    cursor = endTime;
  }

  return {
    mood,
    seed: state.seed,
    segments,
    totalDuration: segments.length > 0 ? segments[segments.length - 1].endTime : 0,
  };
}

/* ==========================================================================
   Offscreen Vignette & Blurred Backdrop Pre-baking
   ========================================================================== */

function createVignetteCanvas(width, height, strength) {
  if (!strength || strength <= 0) return null;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  const cx = width / 2;
  const cy = height / 2;
  const innerR = Math.min(width, height) * 0.34;
  const outerR = Math.hypot(cx, cy);

  const grad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  grad.addColorStop(0.7, `rgba(0, 0, 0, ${(strength * 0.38).toFixed(3)})`);
  grad.addColorStop(1, `rgba(0, 0, 0, ${clamp(strength, 0, 0.85).toFixed(3)})`);

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
  return c;
}

function createPreBlurredBackdrop(source, srcW, srcH, targetW, targetH) {
  // Render onto a small offscreen canvas so blur is fast and silky at 30fps
  const smallW = Math.max(64, Math.round(targetW / 10));
  const smallH = Math.max(64, Math.round(targetH / 10));
  const c = document.createElement('canvas');
  c.width = smallW;
  c.height = smallH;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  const scale = Math.max(smallW / Math.max(1, srcW), smallH / Math.max(1, srcH)) * 1.15;
  const dw = srcW * scale;
  const dh = srcH * scale;
  const dx = (smallW - dw) / 2;
  const dy = (smallH - dh) / 2;

  if ('filter' in ctx) {
    ctx.filter = 'blur(8px) brightness(0.68) saturate(1.15)';
  }
  ctx.drawImage(source, dx, dy, dw, dh);
  ctx.filter = 'none';

  // Subtle dark scrim so foreground photo pops clearly
  ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
  ctx.fillRect(0, 0, smallW, smallH);
  return c;
}

/* ==========================================================================
   Memory-Safe Sliding Window Asset Loader
   ========================================================================== */

class RenderAssetPool {
  constructor(canvasW, canvasH, fitMode, audioCtx, clipAudioDest, mixClipAudio) {
    this.canvasW = canvasW;
    this.canvasH = canvasH;
    this.fitMode = fitMode;
    this.audioCtx = audioCtx;
    this.clipAudioDest = clipAudioDest;
    this.mixClipAudio = mixClipAudio;

    this.loaded = new Map(); // segmentIndex -> asset object
    this.loading = new Map(); // segmentIndex -> Promise
    this.disposed = false;
    this.videoBlurScratch = document.createElement('canvas');
    this.videoBlurScratch.width = Math.max(48, Math.round(canvasW / 18));
    this.videoBlurScratch.height = Math.max(48, Math.round(canvasH / 18));
  }

  async ensureLoaded(segment) {
    if (this.loaded.has(segment.index)) {
      return this.loaded.get(segment.index);
    }
    if (this.loading.has(segment.index)) {
      return this.loading.get(segment.index);
    }

    const promise =
      segment.mediaItem.type === 'video'
        ? this._loadVideoAsset(segment)
        : this._loadImageAsset(segment);

    this.loading.set(segment.index, promise);

    try {
      const asset = await promise;
      if (this.disposed) {
        // Prefetch finished after the render ended or was cancelled: free it right away
        this._disposeAsset(asset);
      } else {
        this.loaded.set(segment.index, asset);
      }
      return asset;
    } finally {
      this.loading.delete(segment.index);
    }
  }

  prefetch(segment) {
    if (!segment || this.loaded.has(segment.index) || this.loading.has(segment.index)) {
      return;
    }
    this.ensureLoaded(segment).catch(() => {});
  }

  getSync(segmentIndex) {
    return this.loaded.get(segmentIndex) || null;
  }

  releaseBefore(minIndexToKeep) {
    for (const [idx, asset] of this.loaded.entries()) {
      if (idx < minIndexToKeep) {
        this._disposeAsset(asset);
        this.loaded.delete(idx);
      }
    }
  }

  disposeAll() {
    this.disposed = true;
    for (const asset of this.loaded.values()) {
      this._disposeAsset(asset);
    }
    this.loaded.clear();
    this.loading.clear();
  }

  async _loadImageAsset(segment) {
    const file = segment.mediaItem.file;
    let source = null;
    let width = 0;
    let height = 0;
    let isBitmap = false;
    let tempUrl = null;

    try {
      if (typeof createImageBitmap === 'function') {
        source = await createImageBitmap(file);
        width = source.width;
        height = source.height;
        isBitmap = true;
      } else {
        throw new Error('fallback');
      }
    } catch {
      tempUrl = URL.createObjectURL(file);
      try {
        source = await new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = tempUrl;
        });
        width = source.naturalWidth || this.canvasW;
        height = source.naturalHeight || this.canvasH;
      } catch {
        if (tempUrl) URL.revokeObjectURL(tempUrl);
        return { kind: 'fallback', width: this.canvasW, height: this.canvasH };
      }
    }

    const backdrop =
      this.fitMode === 'blur-backdrop'
        ? createPreBlurredBackdrop(source, width, height, this.canvasW, this.canvasH)
        : null;

    return {
      kind: 'image',
      source,
      width,
      height,
      isBitmap,
      tempUrl,
      backdrop,
    };
  }

  _loadVideoAsset(segment) {
    return new Promise((resolve) => {
      const objectUrl = URL.createObjectURL(segment.mediaItem.file);
      const video = document.createElement('video');
      video.playsInline = true;
      video.preload = 'auto';
      video.muted = !this.mixClipAudio;
      video.volume = 1;

      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        video.oncanplay = null;
        video.onloadeddata = null;
        video.onerror = null;

        if (!ok) {
          URL.revokeObjectURL(objectUrl);
          resolve({ kind: 'fallback', width: this.canvasW, height: this.canvasH });
          return;
        }

        let audioSourceNode = null;
        let audioGainNode = null;

        if (this.mixClipAudio && this.audioCtx && this.clipAudioDest) {
          try {
            audioSourceNode = this.audioCtx.createMediaElementSource(video);
            audioGainNode = this.audioCtx.createGain();
            audioGainNode.gain.value = 0.85;
            audioSourceNode.connect(audioGainNode);
            audioGainNode.connect(this.clipAudioDest);
          } catch {
            video.muted = true;
          }
        }

        resolve({
          kind: 'video',
          video,
          objectUrl,
          width: video.videoWidth || this.canvasW,
          height: video.videoHeight || this.canvasH,
          started: false,
          audioSourceNode,
          audioGainNode,
        });
      };

      const timer = window.setTimeout(() => done(video.readyState >= 2), 6000);
      video.onloadeddata = () => done(true);
      video.oncanplay = () => done(true);
      video.onerror = () => done(false);
      video.src = objectUrl;
      video.load();
    });
  }

  _disposeAsset(asset) {
    if (!asset) return;
    if (asset.kind === 'image') {
      if (asset.isBitmap && typeof asset.source?.close === 'function') {
        asset.source.close();
      }
      if (asset.tempUrl) URL.revokeObjectURL(asset.tempUrl);
    } else if (asset.kind === 'video') {
      try {
        asset.video.pause();
        asset.video.removeAttribute('src');
        asset.video.load();
      } catch {
        // ignore
      }
      if (asset.audioSourceNode) {
        try {
          asset.audioSourceNode.disconnect();
        } catch {
          // ignore
        }
      }
      if (asset.audioGainNode) {
        try {
          asset.audioGainNode.disconnect();
        } catch {
          // ignore
        }
      }
      if (asset.objectUrl) URL.revokeObjectURL(asset.objectUrl);
    }
  }
}

/* ==========================================================================
   Frame Drawing: Motion, Framing & Transitions
   ========================================================================== */

function computeMotionTransform(segment, localProgress, width, height, shakeIntensity) {
  const p = clamp(localProgress, 0, 1);
  const smoothP = easeInOutCubic(p);
  const zoomMax = segment.zoomAmount || 1.1;

  let scale = 1;
  let tx = 0;
  let ty = 0;
  let rot = 0;

  switch (segment.motion) {
    case 'ken-burns-in-slow':
      scale = lerp(1.0, zoomMax, p);
      tx = lerp(-width * 0.012, width * 0.012, p);
      break;

    case 'ken-burns-out-slow':
      scale = lerp(zoomMax, 1.0, p);
      ty = lerp(-height * 0.012, height * 0.012, p);
      break;

    case 'ken-burns-in':
      scale = lerp(1.02, zoomMax + 0.04, p);
      tx = lerp(width * 0.015, -width * 0.015, smoothP);
      break;

    case 'fast-zoom-in':
      scale = lerp(1.02, zoomMax + 0.1, easeOutCubic(p));
      break;

    case 'fast-zoom-out':
      scale = lerp(zoomMax + 0.1, 1.02, easeOutCubic(p));
      break;

    case 'pan-gentle':
      scale = 1.08;
      tx = lerp(-width * 0.025, width * 0.025, smoothP);
      break;

    case 'pan-left':
      scale = 1.1;
      tx = lerp(width * 0.032, -width * 0.032, smoothP);
      break;

    case 'pan-right':
      scale = 1.1;
      tx = lerp(-width * 0.032, width * 0.032, smoothP);
      break;

    case 'dynamic-pan':
      scale = 1.13;
      tx = lerp(-width * 0.042, width * 0.042, easeOutCubic(p));
      ty = lerp(height * 0.015, -height * 0.015, smoothP);
      break;

    case 'rapid-pan':
      scale = 1.15;
      tx = lerp(width * 0.05, -width * 0.05, p);
      break;

    case 'gentle-tilt':
      scale = lerp(1.06, 1.13, p);
      rot = lerp(-0.022, 0.022, smoothP);
      break;

    case 'micro-shake':
      scale = lerp(1.07, 1.13, p);
      tx = Math.sin(p * 34) * width * 0.008;
      ty = Math.cos(p * 29) * height * 0.008;
      rot = Math.sin(p * 23) * 0.009;
      break;

    case 'impact-shake': {
      // Strong shake at entry that settles slightly then pulses
      const decay = 0.45 + 0.55 * Math.exp(-p * 3.5);
      const amp = Math.max(0.5, shakeIntensity || 0.8) * decay;
      scale = lerp(1.12, 1.2, easeOutCubic(p));
      tx = Math.sin(p * 52 + segment.index) * width * 0.016 * amp;
      ty = Math.cos(p * 47 + segment.index * 2) * height * 0.016 * amp;
      rot = Math.sin(p * 38) * 0.016 * amp;
      break;
    }

    default:
      scale = lerp(1.0, 1.07, p);
      break;
  }

  return { scale, tx, ty, rot };
}

function drawAssetToCanvas(ctx, asset, segment, localProgress, opts) {
  const { width, height, fitMode, mood, blurScratch } = opts;

  ctx.save();

  if (!asset || asset.kind === 'fallback') {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
    return;
  }

  const drawSource = asset.kind === 'video' ? asset.video : asset.source;
  const srcW = Math.max(1, asset.width);
  const srcH = Math.max(1, asset.height);

  // 1. Blurred backdrop layer (when using blur-backdrop framing)
  if (fitMode === 'blur-backdrop') {
    if (asset.kind === 'image' && asset.backdrop) {
      ctx.drawImage(asset.backdrop, 0, 0, width, height);
    } else if (asset.kind === 'video' && blurScratch) {
      // Fast low-res downscale-upscale backdrop for videos
      const bCtx = blurScratch.getContext('2d');
      if (bCtx) {
        const bw = blurScratch.width;
        const bh = blurScratch.height;
        const coverScale = Math.max(bw / srcW, bh / srcH);
        const dw = srcW * coverScale;
        const dh = srcH * coverScale;
        bCtx.drawImage(drawSource, (bw - dw) / 2, (bh - dh) / 2, dw, dh);
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(blurScratch, 0, 0, width, height);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
    } else {
      ctx.fillStyle = '#0b1020';
      ctx.fillRect(0, 0, width, height);
    }
  } else {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);
  }

  // 2. Apply Mood Color Grading & Motion Transform
  const { scale, tx, ty, rot } = computeMotionTransform(
    segment,
    localProgress,
    width,
    height,
    mood.shakeIntensity
  );

  const baseScale =
    fitMode === 'cover'
      ? Math.max(width / srcW, height / srcH)
      : Math.min(width / srcW, height / srcH);

  const drawW = srcW * baseScale;
  const drawH = srcH * baseScale;

  ctx.translate(width / 2 + tx, height / 2 + ty);
  if (rot !== 0) ctx.rotate(rot);
  ctx.scale(scale, scale);

  if ('filter' in ctx && mood.colorFilter) {
    ctx.filter = mood.colorFilter;
  }

  // Soft shadow behind foreground frame in blur-backdrop mode if letterboxed/pillarboxed
  if (fitMode === 'blur-backdrop' && (drawW < width * 0.98 || drawH < height * 0.98)) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 32;
  }

  ctx.drawImage(drawSource, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

function compositeTransitionFrame(
  mainCtx,
  layerA,
  layerB,
  transitionType,
  rawProgress,
  width,
  height,
  rngSeed
) {
  const t = clamp(rawProgress, 0, 1);
  const e = easeInOutCubic(t);
  const fastE = easeOutCubic(t);

  mainCtx.save();
  mainCtx.clearRect(0, 0, width, height);

  switch (transitionType) {
    case 'slide-left':
    case 'whip-left': {
      const k = transitionType === 'whip-left' ? fastE : e;
      const offset = width * k;
      mainCtx.drawImage(layerA, -offset, 0);
      mainCtx.drawImage(layerB, width - offset, 0);
      if (transitionType === 'whip-left') {
        const smear = Math.sin(t * Math.PI) * 0.22;
        mainCtx.globalAlpha = smear;
        mainCtx.drawImage(layerB, width - offset + 28, 0);
      }
      break;
    }

    case 'slide-right':
    case 'whip-right': {
      const k = transitionType === 'whip-right' ? fastE : e;
      const offset = width * k;
      mainCtx.drawImage(layerA, offset, 0);
      mainCtx.drawImage(layerB, -width + offset, 0);
      if (transitionType === 'whip-right') {
        const smear = Math.sin(t * Math.PI) * 0.22;
        mainCtx.globalAlpha = smear;
        mainCtx.drawImage(layerB, -width + offset - 28, 0);
      }
      break;
    }

    case 'soft-zoom': {
      const outScale = lerp(1, 1.09, e);
      mainCtx.save();
      mainCtx.translate(width / 2, height / 2);
      mainCtx.scale(outScale, outScale);
      mainCtx.drawImage(layerA, -width / 2, -height / 2);
      mainCtx.restore();

      const inScale = lerp(1.06, 1, e);
      mainCtx.save();
      mainCtx.globalAlpha = e;
      mainCtx.translate(width / 2, height / 2);
      mainCtx.scale(inScale, inScale);
      mainCtx.drawImage(layerB, -width / 2, -height / 2);
      mainCtx.restore();
      break;
    }

    case 'zoom-pop':
    case 'zoom-punch': {
      const maxZoom = transitionType === 'zoom-punch' ? 1.24 : 1.14;
      mainCtx.drawImage(layerA, 0, 0);
      const inScale = lerp(maxZoom, 1, fastE);
      mainCtx.save();
      mainCtx.globalAlpha = fastE;
      mainCtx.translate(width / 2, height / 2);
      mainCtx.scale(inScale, inScale);
      mainCtx.drawImage(layerB, -width / 2, -height / 2);
      mainCtx.restore();
      break;
    }

    case 'flash-cut': {
      mainCtx.drawImage(t < 0.5 ? layerA : layerB, 0, 0);
      const flashAlpha = Math.sin(t * Math.PI) * 0.88;
      mainCtx.fillStyle = `rgba(255, 255, 255, ${flashAlpha.toFixed(3)})`;
      mainCtx.fillRect(0, 0, width, height);
      break;
    }

    case 'dip-black':
    case 'dip-warm': {
      const dipColor = transitionType === 'dip-warm' ? '45, 22, 18' : '0, 0, 0';
      if (t < 0.5) {
        mainCtx.drawImage(layerA, 0, 0);
        mainCtx.fillStyle = `rgba(${dipColor}, ${(t * 2).toFixed(3)})`;
        mainCtx.fillRect(0, 0, width, height);
      } else {
        mainCtx.drawImage(layerB, 0, 0);
        mainCtx.fillStyle = `rgba(${dipColor}, ${((1 - t) * 2).toFixed(3)})`;
        mainCtx.fillRect(0, 0, width, height);
      }
      break;
    }

    case 'glitch-cut': {
      const base = t < 0.5 ? layerA : layerB;
      mainCtx.drawImage(base, 0, 0);
      const intensity = Math.sin(t * Math.PI);
      const rng = createSeededRng(rngSeed + Math.floor(t * 20));
      const slices = 6;
      for (let s = 0; s < slices; s += 1) {
        const sy = Math.floor(rng() * height);
        const sh = Math.max(8, Math.floor((0.04 + rng() * 0.12) * height));
        const shift = (rng() - 0.5) * width * 0.14 * intensity;
        const srcLayer = rng() > 0.5 ? layerB : layerA;
        mainCtx.drawImage(srcLayer, 0, sy, width, sh, shift, sy, width, sh);
      }
      if (intensity > 0.65) {
        mainCtx.fillStyle = `rgba(255, 45, 85, ${(intensity * 0.18).toFixed(3)})`;
        mainCtx.fillRect(0, 0, width, height);
      }
      break;
    }

    case 'crossfade':
    default: {
      mainCtx.drawImage(layerA, 0, 0);
      mainCtx.globalAlpha = e;
      mainCtx.drawImage(layerB, 0, 0);
      break;
    }
  }

  mainCtx.restore();
}

/* ==========================================================================
   Audio Decoding & Fallback Preparation
   ========================================================================== */

async function resolveMusicAudioBuffer(state, audioCtx, onStatus) {
  let track = state.audioTrack;

  // User explicitly chose silence
  if (track && track.source === 'none') {
    return { buffer: null, usedTrackTitle: '', status: 'silent' };
  }

  // Auto-pick a built-in synth track if nothing was selected yet
  if (!track) {
    const synthList = getSynthTrackMetaList(state.mood);
    track = synthList[0] || null;
  }

  if (!track) {
    return { buffer: null, usedTrackTitle: '', status: 'silent' };
  }

  const decodeFromBlob = async (blob) => {
    const arr = await blob.arrayBuffer();
    return audioCtx.decodeAudioData(arr);
  };

  try {
    if (track.source === 'custom' && track.file) {
      onStatus?.(t('render.decodingCustom', { title: track.title }));
      const buffer = await decodeFromBlob(track.file);
      return { buffer, usedTrackTitle: track.title, status: 'ok' };
    }

    if (track.source === 'synth') {
      onStatus?.(t('render.synthesizing', { title: track.title }));
      const ready = track.blob ? track : await generateSynthTrack(track);
      const buffer = await decodeFromBlob(ready.blob);
      return { buffer, usedTrackTitle: ready.title, status: 'ok' };
    }

    if (track.source === 'online' && track.url) {
      onStatus?.(t('render.downloading', { title: track.title }));
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 14000);
      try {
        const res = await fetch(track.url, { mode: 'cors', signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const arr = await res.arrayBuffer();
        onStatus?.(t('render.decoding', { title: track.title }));
        const buffer = await audioCtx.decodeAudioData(arr);
        return { buffer, usedTrackTitle: track.title, status: 'ok' };
      } finally {
        window.clearTimeout(timeout);
      }
    }
  } catch (err) {
    console.warn('Selected soundtrack could not be decoded for export, using Built-in Studio Synth:', err);
  }

  // Automatic CORS-safe fallback to Built-in Studio Synth
  try {
    const synthList = getSynthTrackMetaList(state.mood);
    const rng = createSeededRng(state.seed);
    const fallbackMeta = synthList[Math.floor(rng() * synthList.length)] || synthList[0];
    if (fallbackMeta) {
      onStatus?.(t('render.fallback', { title: fallbackMeta.title }));
      const ready = await generateSynthTrack(fallbackMeta);
      const buffer = await decodeFromBlob(ready.blob);
      return { buffer, usedTrackTitle: ready.title, status: 'fallback' };
    }
  } catch (fallbackErr) {
    console.warn('Fallback synth audio failed:', fallbackErr);
  }

  return { buffer: null, usedTrackTitle: '', status: 'unavailable' };
}

/* ==========================================================================
   Main Render Pipeline
   ========================================================================== */

export function renderMoodReelVideo(
  state,
  {
    previewCanvas,
    onProgress,
    onStatus,
  } = {}
) {
  let isCancelled = false;
  let activeRecorder = null;

  const cancel = () => {
    isCancelled = true;
    if (activeRecorder && activeRecorder.state === 'recording') {
      try {
        activeRecorder.stop();
      } catch {
        // ignore
      }
    }
  };

  const promise = (async () => {
    if (!state.media || state.media.length === 0) {
      throw new Error(t('render.errorNoMedia'));
    }

    const timeline = buildRenderTimeline(state);
    if (timeline.segments.length === 0 || timeline.totalDuration <= 0) {
      throw new Error(t('render.errorZero'));
    }

    const { aspectRatio, resolution, fps = 30, fitMode, videoAudioMode } = state.videoSettings;
    const preferredFormat = state.videoSettings?.outputFormat === 'webm' ? 'webm' : 'mp4';
    const { width, height } = getCanvasDimensions(aspectRatio, resolution);
    const mixClipAudio = videoAudioMode === 'mix';

    // Use provided preview canvas directly so user watches live rendering
    const mainCanvas = previewCanvas || document.createElement('canvas');
    mainCanvas.width = width;
    mainCanvas.height = height;
    const mainCtx = mainCanvas.getContext('2d', { alpha: false });
    if (!mainCtx) throw new Error(t('render.errorCanvas'));

    // Reusable layer canvases for transitions (no per-frame allocation)
    const layerA = document.createElement('canvas');
    layerA.width = width;
    layerA.height = height;
    const ctxA = layerA.getContext('2d', { alpha: false });

    const layerB = document.createElement('canvas');
    layerB.width = width;
    layerB.height = height;
    const ctxB = layerB.getContext('2d', { alpha: false });

    const vignetteCanvas = createVignetteCanvas(width, height, timeline.mood.vignette);

    // Setup Web Audio Context & Destination Stream
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const audioCtx = AudioCtx ? new AudioCtx() : null;
    if (audioCtx && audioCtx.state === 'suspended') {
      try {
        await audioCtx.resume();
      } catch {
        // ignore
      }
    }

    const audioDest = audioCtx ? audioCtx.createMediaStreamDestination() : null;
    const masterAudioGain = audioCtx ? audioCtx.createGain() : null;
    if (masterAudioGain && audioDest) {
      masterAudioGain.gain.value = 1;
      masterAudioGain.connect(audioDest);
    }

    let musicBuffer = null;
    let musicMeta = { usedTrackTitle: '', status: 'unavailable' };
    let musicSourceNode = null;
    let musicGainNode = null;

    const pool = new RenderAssetPool(
      width,
      height,
      fitMode,
      audioCtx,
      masterAudioGain,
      mixClipAudio
    );

    let captureStream = null;
    let combinedStream = null;
    let frameTimerId = null;
    let rafId = null;

    try {
      // 1. Decode soundtrack
      if (audioCtx && audioDest) {
        const musicRes = await resolveMusicAudioBuffer(state, audioCtx, onStatus);
        musicBuffer = musicRes.buffer;
        musicMeta = musicRes;
      }

      if (isCancelled) throw new DOMException('Render cancelled', 'AbortError');

      // 2. Preload first clip (and prefetch second) before starting clock
      onStatus?.(t('render.loadingScene'));
      await pool.ensureLoaded(timeline.segments[0]);
      if (timeline.segments[1]) {
        pool.prefetch(timeline.segments[1]);
      }

      if (isCancelled) throw new DOMException('Render cancelled', 'AbortError');

      // 3. Configure MediaRecorder stream (strictly match codec to real tracks)
      const hasAnyAudio = Boolean(
        audioDest &&
          (musicBuffer || (mixClipAudio && state.media.some((m) => m.type === 'video')))
      );

      captureStream = mainCanvas.captureStream(fps);
      const audioTracks = hasAnyAudio && audioDest ? audioDest.stream.getAudioTracks() : [];
      const streamHasAudio = audioTracks.length > 0;
      combinedStream = new MediaStream([...captureStream.getVideoTracks(), ...audioTracks]);

      const videoBitsPerSecond = resolution === '1080p' ? 8_000_000 : 4_500_000;
      const formatInfo = createSafeMediaRecorder(combinedStream, {
        preferredFormat,
        hasAudio: streamHasAudio,
        videoBitsPerSecond,
        audioBitsPerSecond: 128000,
      });

      const chunks = [];
      const recorder = formatInfo.recorder;
      activeRecorder = recorder;

      const recordingDone = new Promise((resolve, reject) => {
        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };
        recorder.onerror = (e) => {
          reject(e.error || new Error('MediaRecorder encountered an error.'));
        };
        recorder.onstop = () => {
          const firstChunkType = chunks.find((c) => c && c.type)?.type || '';
          const finalType =
            recorder.mimeType || firstChunkType || formatInfo.mimeType || 'video/webm';
          resolve(new Blob(chunks, { type: finalType }));
        };
      });

      // 4. Start Background Music synchronized to totalDuration
      if (musicBuffer && audioCtx && masterAudioGain) {
        musicSourceNode = audioCtx.createBufferSource();
        musicSourceNode.buffer = musicBuffer;
        musicSourceNode.loop = true;

        musicGainNode = audioCtx.createGain();
        const now = audioCtx.currentTime;
        const fadeIn = Math.min(0.8, timeline.totalDuration * 0.2);
        const fadeOut = Math.min(1.8, timeline.totalDuration * 0.25);
        const targetVol = mixClipAudio ? 0.58 : 0.9;

        musicGainNode.gain.setValueAtTime(0.001, now);
        musicGainNode.gain.linearRampToValueAtTime(targetVol, now + fadeIn);
        const fadeOutStart = Math.max(now + fadeIn, now + timeline.totalDuration - fadeOut);
        musicGainNode.gain.setValueAtTime(targetVol, fadeOutStart);
        musicGainNode.gain.linearRampToValueAtTime(0.0001, now + timeline.totalDuration);

        musicSourceNode.connect(musicGainNode);
        musicGainNode.connect(masterAudioGain);

        // If song is significantly longer than video, allow seeded start offset for variety
        let startOffset = 0;
        if (musicBuffer.duration > timeline.totalDuration * 1.8 && state.audioTrack?.source === 'online') {
          const rng = createSeededRng(state.seed ^ 0x51a3);
          const maxOffset = Math.max(0, musicBuffer.duration - timeline.totalDuration - 2);
          startOffset = Math.floor(rng() * Math.min(maxOffset, 45));
        }

        musicSourceNode.start(now, startOffset);
      }

      // 5. Start recording & real-time render loop
      onStatus?.(
        t('render.start', {
          count: timeline.segments.length,
          mood: moodText(timeline.mood.id, 'name'),
          format: formatInfo.extension.toUpperCase(),
        })
      );
      recorder.start(250);

      const totalDuration = timeline.totalDuration;
      const startClock = performance.now();
      let lastReportedClip = -1;

      const drawOpts = {
        width,
        height,
        fitMode,
        mood: timeline.mood,
        blurScratch: pool.videoBlurScratch,
      };

      const renderFrameAt = (elapsedSec) => {
        // Find active segments at current timestamp (max 2 during transition overlap)
        const active = [];
        for (let i = 0; i < timeline.segments.length; i += 1) {
          const seg = timeline.segments[i];
          if (elapsedSec >= seg.startTime && elapsedSec <= seg.endTime) {
            active.push(seg);
          } else if (seg.startTime > elapsedSec) {
            break;
          }
        }

        if (active.length === 0) {
          active.push(timeline.segments[timeline.segments.length - 1]);
        }

        const primary = active[active.length - 1];

        // Prefetch next 1-2 segments and release older ones to keep RAM flat
        if (timeline.segments[primary.index + 1]) {
          pool.prefetch(timeline.segments[primary.index + 1]);
        }
        pool.releaseBefore(Math.max(0, active[0].index));

        // Start playback for any active video clips that haven't started yet
        for (const seg of active) {
          const asset = pool.getSync(seg.index);
          if (asset && asset.kind === 'video' && !asset.started) {
            asset.started = true;
            try {
              asset.video.currentTime = 0;
              asset.video.play().catch(() => {});
            } catch {
              // ignore
            }
          }
        }

        // Draw single clip or composite transition between 2 overlapping clips
        if (active.length === 1) {
          const seg = active[0];
          const asset = pool.getSync(seg.index);
          const localP = (elapsedSec - seg.startTime) / Math.max(0.01, seg.duration);
          drawAssetToCanvas(mainCtx, asset, seg, localP, drawOpts);

          // Opening fade-in on very first clip
          if (seg.index === 0) {
            const fadeInDur = Math.min(0.65, seg.duration * 0.35);
            if (elapsedSec < fadeInDur) {
              const alpha = 1 - clamp(elapsedSec / fadeInDur, 0, 1);
              mainCtx.fillStyle = `rgba(0, 0, 0, ${alpha.toFixed(3)})`;
              mainCtx.fillRect(0, 0, width, height);
            }
          }
        } else {
          const outgoing = active[0];
          const incoming = active[1];
          const assetA = pool.getSync(outgoing.index);
          const assetB = pool.getSync(incoming.index);

          const pA = (elapsedSec - outgoing.startTime) / Math.max(0.01, outgoing.duration);
          const pB = (elapsedSec - incoming.startTime) / Math.max(0.01, incoming.duration);

          drawAssetToCanvas(ctxA, assetA, outgoing, pA, drawOpts);
          drawAssetToCanvas(ctxB, assetB, incoming, pB, drawOpts);

          const transDur = Math.max(0.05, outgoing.endTime - incoming.startTime);
          const transP = (elapsedSec - incoming.startTime) / transDur;

          compositeTransitionFrame(
            mainCtx,
            layerA,
            layerB,
            incoming.transitionIn,
            transP,
            width,
            height,
            incoming.rngSeed
          );
        }

        // Stamp pre-baked vignette overlay
        if (vignetteCanvas) {
          mainCtx.drawImage(vignetteCanvas, 0, 0);
        }

        // Graceful fade-out to black at the end of the movie
        const fadeOutDur = Math.min(0.85, totalDuration * 0.2);
        const timeRemaining = totalDuration - elapsedSec;
        if (timeRemaining < fadeOutDur) {
          const alpha = clamp(1 - timeRemaining / fadeOutDur, 0, 1);
          mainCtx.fillStyle = `rgba(0, 0, 0, ${alpha.toFixed(3)})`;
          mainCtx.fillRect(0, 0, width, height);
        }

        // Report progress & current clip index
        const pct = clamp((elapsedSec / totalDuration) * 100, 0, 100);
        if (primary.index !== lastReportedClip) {
          lastReportedClip = primary.index;
          onStatus?.(
            t('render.clip', {
              index: primary.index + 1,
              total: timeline.segments.length,
              name: primary.mediaItem.name,
            })
          );
        }
        onProgress?.({
          percent: pct,
          elapsed: Math.min(elapsedSec, totalDuration),
          total: totalDuration,
          clipIndex: primary.index + 1,
          clipCount: timeline.segments.length,
        });
      };

      await new Promise((resolveLoop) => {
        let finished = false;
        const finishLoop = () => {
          if (finished) return;
          finished = true;
          if (rafId !== null) cancelAnimationFrame(rafId);
          if (frameTimerId !== null) clearInterval(frameTimerId);
          resolveLoop();
        };

        // Draw at the recording frame rate even on 120/144 Hz displays, where every
        // extra frame would be wasted work (the stream only captures `fps` frames)
        const minFrameGap = 1000 / fps - 5;
        let lastFrameAt = -Infinity;

        const tick = () => {
          if (finished) return;
          if (isCancelled) {
            finishLoop();
            return;
          }

          const now = performance.now();
          const elapsedSec = (now - startClock) / 1000;
          if (elapsedSec >= totalDuration) {
            renderFrameAt(totalDuration);
            finishLoop();
            return;
          }

          if (now - lastFrameAt < minFrameGap) return;
          lastFrameAt = now;
          renderFrameAt(elapsedSec);
        };

        const rafLoop = () => {
          if (finished) return;
          tick();
          if (!finished) {
            rafId = requestAnimationFrame(rafLoop);
          }
        };

        // Background-tab safety timer keeps frames ticking if rAF pauses
        frameTimerId = window.setInterval(tick, Math.round(1000 / Math.min(fps, 30)));
        rafId = requestAnimationFrame(rafLoop);
      });

      // Stop music cleanly
      if (musicSourceNode) {
        try {
          musicSourceNode.stop();
        } catch {
          // ignore
        }
      }

      if (recorder.state === 'recording') {
        onStatus?.(t('render.finalizing'));
        recorder.stop();
      }

      const blob = await recordingDone;

      if (isCancelled) {
        throw new DOMException('Render cancelled', 'AbortError');
      }

      const finalMimeType =
        blob.type || recorder.mimeType || formatInfo.mimeType || 'video/webm';
      const finalExtension = getExtensionForMimeType(finalMimeType);
      const usedFormatFallback =
        formatInfo.usedFallback || (preferredFormat === 'mp4' && finalExtension !== 'mp4');

      const blobUrl = URL.createObjectURL(blob);
      return {
        blob,
        blobUrl,
        mimeType: finalMimeType,
        extension: finalExtension,
        usedFormatFallback,
        duration: totalDuration,
        width,
        height,
        clipCount: timeline.segments.length,
        seed: timeline.seed,
        soundtrackUsed: musicMeta.usedTrackTitle,
        soundtrackStatus: musicMeta.status,
      };
    } finally {
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (frameTimerId !== null) clearInterval(frameTimerId);
      pool.disposeAll();

      if (musicSourceNode) {
        try {
          musicSourceNode.stop();
          musicSourceNode.disconnect();
        } catch {
          // ignore
        }
      }
      if (captureStream) {
        captureStream.getTracks().forEach((t) => t.stop());
      }
      if (combinedStream) {
        combinedStream.getTracks().forEach((t) => t.stop());
      }
      if (audioCtx && audioCtx.state !== 'closed') {
        audioCtx.close().catch(() => {});
      }
      activeRecorder = null;
    }
  })();

  return { promise, cancel };
}