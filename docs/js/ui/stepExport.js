/**
 * Step 4 UI — Iteration 5 Complete Remix Studio
 * Features:
 * - Live canvas render monitor & player
 * - One-click Remix Video (fresh procedural seed + optional soundtrack swap)
 * - Session Takes history (compare up to 4 generated variations safely in RAM)
 * - Stale-project detection when navigating back to edit photos, order, or mood
 * - Quick-edit navigation shortcuts & Reset Project action
 */

import { getState, setState, regenerateSeed, resetState } from '../state.js';
import { getMoodProfile, buildDirectorPlan, pickRemixTrack } from '../moodEngine.js';
import { renderMoodReelVideo } from '../renderer.js';
import { formatDuration, formatFileSize, escapeHtml } from '../mediaManager.js';
import { goToStep, showToast, showConfirmDialog } from './wizardNav.js';

const MAX_SAVED_TAKES = 4;

let activeRenderJob = null;
let suppressAutoRenderOnce = false;
let swapMusicOnRemix = true;
let renderTakes = []; // [{ id, number, blobUrl, mimeType, extension, duration, size, width, height, moodId, moodName, moodEmoji, seed, soundtrackUsed }]
let activeTakeId = null;
let takeCounter = 0;

export function cancelActiveRender() {
  if (activeRenderJob) {
    activeRenderJob.cancel();
    activeRenderJob = null;
  }
}

export function clearRenderTakes() {
  for (const take of renderTakes) {
    if (take.blobUrl) {
      URL.revokeObjectURL(take.blobUrl);
    }
  }
  renderTakes = [];
  activeTakeId = null;
  takeCounter = 0;
  suppressAutoRenderOnce = false;
}

export function resetExportUiFlags() {
  suppressAutoRenderOnce = false;
}

function getActiveTake() {
  if (renderTakes.length === 0) return null;
  return renderTakes.find((t) => t.id === activeTakeId) || renderTakes[0];
}

function pushRenderTake(take) {
  renderTakes.unshift(take);
  activeTakeId = take.id;

  // Keep memory footprint bounded by revoking oldest takes beyond MAX_SAVED_TAKES
  while (renderTakes.length > MAX_SAVED_TAKES) {
    const evicted = renderTakes.pop();
    if (evicted?.blobUrl) {
      URL.revokeObjectURL(evicted.blobUrl);
    }
  }
}

function buildDownloadFilename(take) {
  const moodSlug = (take.moodId || 'movie').toLowerCase();
  const stamp = new Date().toISOString().slice(0, 10);
  const seedShort = String(take.seed || '').slice(-4);
  return `MoodReel_${moodSlug}_take${take.number}_${seedShort}_${stamp}.${take.extension || 'webm'}`;
}

function updateLiveProgressUI({ percent, elapsed, total, clipIndex, clipCount }) {
  const bar = document.getElementById('render-progress-bar');
  const pctEl = document.getElementById('render-progress-pct');
  const timeEl = document.getElementById('render-progress-time');
  const badgeEl = document.getElementById('render-live-badge');

  const rounded = Math.round(percent);
  if (bar) bar.style.width = `${rounded}%`;
  if (pctEl) pctEl.textContent = `${rounded}%`;
  if (timeEl) timeEl.textContent = `${formatDuration(elapsed)} / ${formatDuration(total)}`;
  if (badgeEl) badgeEl.textContent = `REC • Clip ${clipIndex} of ${clipCount}`;
}

function updateLiveStatusText(message) {
  const statusEl = document.getElementById('render-status-text');
  if (statusEl) statusEl.textContent = message;
}

export async function startVideoRender() {
  const state = getState();
  if (state.isRendering || activeRenderJob) return;
  if (!state.media || state.media.length === 0) {
    showToast('Add at least one photo or video before rendering.', 'warning');
    return;
  }

  suppressAutoRenderOnce = false;

  setState({
    isRendering: true,
    renderProgress: 0,
  });

  renderStepExport(getState());

  const previewCanvas = document.getElementById('render-live-canvas');
  const snapshotState = getState();
  const mood = getMoodProfile(snapshotState.mood);

  const job = renderMoodReelVideo(snapshotState, {
    previewCanvas,
    onStatus: (msg) => updateLiveStatusText(msg),
    onProgress: (info) => updateLiveProgressUI(info),
  });
  activeRenderJob = job;

  try {
    const result = await job.promise;
    activeRenderJob = null;

    takeCounter += 1;
    const newTake = {
      id: `take_${Date.now()}_${takeCounter}`,
      number: takeCounter,
      blobUrl: result.blobUrl,
      mimeType: result.mimeType,
      extension: result.extension,
      duration: result.duration,
      size: result.blob?.size || 0,
      width: result.width,
      height: result.height,
      moodId: mood.id,
      moodName: mood.name,
      moodEmoji: mood.emoji,
      seed: result.seed,
      soundtrackUsed: result.soundtrackUsed,
      aspectRatio: snapshotState.videoSettings.aspectRatio,
    };

    pushRenderTake(newTake);

    setState({
      isRendering: false,
      renderProgress: 100,
      exportResult: {
        blobUrl: newTake.blobUrl,
        mimeType: newTake.mimeType,
        extension: newTake.extension,
        duration: newTake.duration,
        size: newTake.size,
        width: newTake.width,
        height: newTake.height,
        soundtrackUsed: newTake.soundtrackUsed,
        isStale: false,
      },
    });

    if (result.soundtrackFellBack) {
      showToast(
        `Take #${newTake.number} ready! (Used Built-in Mood Synth due to online CORS restriction)`,
        'info',
        4200
      );
    } else {
      showToast(`Take #${newTake.number} is ready to watch and download!`, 'success');
    }
  } catch (err) {
    activeRenderJob = null;

    if (err?.name === 'AbortError') {
      suppressAutoRenderOnce = true;
      setState({ isRendering: false, renderProgress: 0 });
      showToast('Video rendering cancelled.', 'info', 2400);
    } else {
      console.error('Render failed:', err);
      suppressAutoRenderOnce = true;
      setState({ isRendering: false, renderProgress: 0 });
      showToast(err?.message || 'Failed to render video in this browser.', 'danger', 4500);
    }
  }
}

async function handleRemixVideo() {
  const state = getState();
  if (state.isRendering) return;

  // 1. Roll a brand-new procedural animation/timing seed
  regenerateSeed();

  // 2. Optionally rotate to a fresh soundtrack matching the same mood
  const canSwapMusic =
    swapMusicOnRemix &&
    state.audioTrack?.source !== 'custom' &&
    state.audioTrack?.source !== 'none';

  let swappedTitle = null;
  if (canSwapMusic) {
    const picked = pickRemixTrack(getState());
    if (picked) swappedTitle = picked.title;
  }

  showToast(
    swappedTitle
      ? `Remixing with new animations & "${swappedTitle}"...`
      : 'Remixing with fresh procedural animations & timing...',
    'info',
    2600
  );

  await startVideoRender();
}

export function renderStepExport(state = getState()) {
  const root = document.getElementById('step-export-root');
  if (!root) return;

  // Never interrupt live canvas rendering DOM
  if (state.isRendering && document.getElementById('render-live-canvas')) {
    return;
  }

  const mood = getMoodProfile(state.mood);
  const plan = buildDirectorPlan(state);
  const { exportResult, isRendering, videoSettings } = state;
  const activeTake = getActiveTake();

  const stageAspect = activeTake && !isRendering ? activeTake.aspectRatio : videoSettings.aspectRatio;
  const aspectClass =
    stageAspect === '9:16'
      ? 'stage-vertical'
      : stageAspect === '1:1'
        ? 'stage-square'
        : 'stage-landscape';

  const trackLabel =
    state.audioTrack?.title || `${mood.name} Auto Synth`;

  const canSwapMusic =
    state.audioTrack?.source !== 'custom' && state.audioTrack?.source !== 'none';

  // Stale banner when user went back and modified media, order, mood, or music
  const staleBannerHtml =
    !isRendering && activeTake && exportResult?.isStale
      ? `
      <div class="stale-banner" role="status">
        <div class="stale-banner-text">
          <strong>Project updated:</strong> You edited your media, order, mood, or settings after Take #${activeTake.number} was created.
        </div>
        <button type="button" class="btn btn-primary btn-sm" data-action="start-render">
          ↻ Re-render with Latest Changes
        </button>
      </div>
    `
      : '';

  let bodyHtml = '';

  if (isRendering) {
    bodyHtml = `
      <div class="render-studio">
        <div class="render-stage ${aspectClass}">
          <canvas id="render-live-canvas" class="render-live-canvas"></canvas>
          <div id="render-live-badge" class="render-live-badge">Preparing...</div>
        </div>

        <div class="render-progress-card">
          <div class="render-progress-top">
            <span id="render-status-text" class="render-status-text">Initializing rendering engine...</span>
            <div class="render-progress-nums">
              <span id="render-progress-time">0s / ${formatDuration(plan.totalDuration)}</span>
              <strong id="render-progress-pct">0%</strong>
            </div>
          </div>
          <div class="progress-track">
            <div id="render-progress-bar" class="progress-fill" style="width: 0%"></div>
          </div>
          <div class="render-progress-footer">
            <span class="render-tip">
              Keep this browser tab visible during real-time recording for smooth 30 fps output.
            </span>
            <button type="button" class="btn btn-danger btn-sm" data-action="cancel-render">
              Cancel Render
            </button>
          </div>
        </div>
      </div>
    `;
  } else if (activeTake) {
    const filename = buildDownloadFilename(activeTake);
    const sizeText = activeTake.size ? formatFileSize(activeTake.size) : '—';

    const takesSwitcherHtml =
      renderTakes.length > 1
        ? `
        <div class="takes-bar">
          <span class="takes-label">Session Variations (click to compare):</span>
          <div class="takes-pills">
            ${renderTakes
              .map(
                (t) => `
              <button
                type="button"
                class="take-pill ${t.id === activeTake.id ? 'is-active' : ''}"
                data-action="select-take"
                data-take-id="${t.id}"
                title="Seed #${String(t.seed).slice(-5)} • ${escapeHtml(t.soundtrackUsed)}"
              >
                ${t.moodEmoji} Take #${t.number}
              </button>
            `
              )
              .join('')}
          </div>
        </div>
      `
        : '';

    bodyHtml = `
      ${staleBannerHtml}

      <div class="export-ready-wrap">
        ${takesSwitcherHtml}

        <div class="render-stage ${aspectClass}">
          <video
            id="exported-video-player"
            class="exported-video-player"
            src="${activeTake.blobUrl}"
            controls
            playsinline
          ></video>
        </div>

        <div class="export-info-bar">
          <div class="export-meta-col">
            <div class="export-meta-pills">
              <span class="summary-pill summary-pill-accent">
                ${activeTake.moodEmoji} Take #${activeTake.number} • ${escapeHtml(activeTake.moodName)}
              </span>
              <span class="summary-stat">${activeTake.width || '—'}×${activeTake.height || '—'}</span>
              <span class="summary-stat">${formatDuration(activeTake.duration)}</span>
              <span class="summary-stat">${sizeText}</span>
              <span class="summary-stat">${(activeTake.extension || 'webm').toUpperCase()}</span>
            </div>
            <div class="export-track-line">
              🎵 Soundtrack: <strong>${escapeHtml(activeTake.soundtrackUsed || 'Silent')}</strong>
              <span class="prop-sep">•</span>
              Seed <code>#${String(activeTake.seed).slice(-5)}</code>
            </div>
          </div>

          <div class="export-primary-actions">
            <button
              type="button"
              class="btn btn-secondary"
              data-action="remix-video"
              title="Generate a fresh variation with different transitions, camera motion, and pacing"
            >
              🎲 Remix Video
            </button>
            <a
              href="${activeTake.blobUrl}"
              download="${escapeHtml(filename)}"
              class="btn btn-primary"
            >
              ⬇ Download (.${activeTake.extension || 'webm'})
            </a>
          </div>
        </div>

        <!-- Remix Option & Non-Destructive Quick Edit Bar -->
        <div class="post-export-toolbar">
          <label class="remix-toggle ${!canSwapMusic ? 'is-disabled' : ''}">
            <input
              type="checkbox"
              id="remix-swap-music"
              ${swapMusicOnRemix && canSwapMusic ? 'checked' : ''}
              ${!canSwapMusic ? 'disabled' : ''}
            />
            <span>
              Swap to another matching soundtrack when clicking <strong>Remix</strong>
              ${!canSwapMusic ? '(locked by custom/silent audio)' : ''}
            </span>
          </label>

          <div class="quick-edit-links">
            <button type="button" class="btn btn-ghost btn-sm" data-action="edit-organize">
              ← Edit Photos &amp; Order
            </button>
            <button type="button" class="btn btn-ghost btn-sm" data-action="edit-mood">
              ← Change Mood &amp; Music
            </button>
            <button type="button" class="btn btn-ghost btn-sm btn-danger-ghost" data-action="start-over">
              ↺ Start New Project
            </button>
          </div>
        </div>
      </div>
    `;
  } else {
    bodyHtml = `
      <div class="render-idle-card">
        <div class="render-idle-icon" aria-hidden="true">${mood.emoji}</div>
        <h2>Ready to render your ${escapeHtml(mood.name)} movie</h2>
        <p>
          MoodReel will combine <strong>${state.media.length}</strong> media
          ${state.media.length === 1 ? 'item' : 'items'} into a
          <strong>${videoSettings.aspectRatio} (${videoSettings.resolution})</strong>
          video (~${formatDuration(plan.totalDuration)}) with procedural animations and
          <strong>${escapeHtml(trackLabel)}</strong>.
        </p>
        <div class="empty-table-actions">
          <button type="button" class="btn btn-primary" data-action="start-render">
            ▶ Start Rendering Video
          </button>
          <button type="button" class="btn btn-secondary" data-action="edit-mood">
            ← Adjust Mood &amp; Music
          </button>
        </div>
      </div>
    `;
  }

  root.innerHTML = `
    <div class="panel-card">
      <div class="step-header step-header-inline">
        <div>
          <h1 class="step-heading" id="step-4-heading">Preview, Remix &amp; Export</h1>
          <p class="step-subtitle">
            Every Remix produces a fresh cut from the same photos. Jump back to any step anytime — nothing is lost.
          </p>
        </div>
        <div class="organize-stats-badge">
          <span>${mood.emoji} <strong>${escapeHtml(mood.name)}</strong></span>
          <span>•</span>
          <span>${videoSettings.aspectRatio} ${videoSettings.resolution}</span>
          <span>•</span>
          <span>${state.media.length} ${state.media.length === 1 ? 'clip' : 'clips'}</span>
        </div>
      </div>

      ${bodyHtml}
    </div>
  `;
}

export function onEnterStepExport() {
  const state = getState();
  renderStepExport(state);

  // Auto-render only when entering Step 4 for the first time with no takes yet
  if (
    !state.isRendering &&
    renderTakes.length === 0 &&
    state.media.length > 0 &&
    !suppressAutoRenderOnce
  ) {
    startVideoRender();
  }
}

export function initStepExport() {
  const root = document.getElementById('step-export-root');
  if (!root) return;

  root.addEventListener('click', async (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;

    const action = target.dataset.action;

    switch (action) {
      case 'start-render':
        startVideoRender();
        break;

      case 'cancel-render':
        cancelActiveRender();
        break;

      case 'remix-video':
        await handleRemixVideo();
        break;

      case 'select-take': {
        const takeId = target.dataset.takeId;
        const found = renderTakes.find((t) => t.id === takeId);
        if (found) {
          activeTakeId = found.id;
          renderStepExport(getState());
        }
        break;
      }

      case 'edit-organize':
        goToStep(2);
        break;

      case 'edit-mood':
        goToStep(3);
        break;

      case 'start-over': {
        const confirmed = await showConfirmDialog({
          title: 'Start a brand-new project?',
          message:
            'This will clear all loaded media, mood settings, and generated video takes from memory. Download your favorite video first if you want to keep it!',
          confirmText: 'Yes, Reset Everything',
        });
        if (confirmed) {
          resetState();
          showToast('Project cleared! Ready to upload new photos & videos.', 'success');
        }
        break;
      }

      default:
        break;
    }
  });

  root.addEventListener('change', (e) => {
    if (e.target.id === 'remix-swap-music') {
      swapMusicOnRemix = e.target.checked;
    }
  });

  renderStepExport(getState());
}