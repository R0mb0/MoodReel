/**
 * Step 4 UI — Iteration 4 Render Studio, Live Canvas Monitor & Video Player
 * (Remix Engine, Stale-Edit Banner & final polish arrive in Iteration 5)
 */

import { getState, setState } from '../state.js';
import { getMoodProfile, buildDirectorPlan } from '../moodEngine.js';
import { renderMoodReelVideo } from '../renderer.js';
import { formatDuration, formatFileSize, escapeHtml } from '../mediaManager.js';
import { showToast } from './wizardNav.js';

let activeRenderJob = null;
let suppressAutoRenderOnce = false;

export function cancelActiveRender() {
  if (activeRenderJob) {
    activeRenderJob.cancel();
    activeRenderJob = null;
  }
}

function buildDownloadFilename(state, ext) {
  const moodSlug = (state.mood || 'movie').toLowerCase();
  const stamp = new Date().toISOString().slice(0, 10);
  return `MoodReel_${moodSlug}_${stamp}.${ext || 'webm'}`;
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

  // Release any previous exported blob URL before rendering a new one
  if (state.exportResult?.blobUrl) {
    URL.revokeObjectURL(state.exportResult.blobUrl);
  }

  setState({
    isRendering: true,
    renderProgress: 0,
    exportResult: {
      blobUrl: null,
      mimeType: null,
      extension: 'webm',
      duration: 0,
      size: 0,
      soundtrackUsed: null,
      isStale: false,
    },
  });

  // Render the live canvas stage immediately
  renderStepExport(getState());

  const previewCanvas = document.getElementById('render-live-canvas');
  const job = renderMoodReelVideo(getState(), {
    previewCanvas,
    onStatus: (msg) => updateLiveStatusText(msg),
    onProgress: (info) => updateLiveProgressUI(info),
  });
  activeRenderJob = job;

  try {
    const result = await job.promise;
    activeRenderJob = null;

    setState({
      isRendering: false,
      renderProgress: 100,
      exportResult: {
        blobUrl: result.blobUrl,
        mimeType: result.mimeType,
        extension: result.extension,
        duration: result.duration,
        size: result.blob?.size || 0,
        width: result.width,
        height: result.height,
        soundtrackUsed: result.soundtrackUsed,
        isStale: false,
      },
    });

    if (result.soundtrackFellBack) {
      showToast(
        'Online track was blocked by CORS — used Built-in Mood Synth instead.',
        'info',
        4200
      );
    } else {
      showToast('Your MoodReel video is ready!', 'success');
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

export function renderStepExport(state = getState()) {
  const root = document.getElementById('step-export-root');
  if (!root) return;

  // Never overwrite the live canvas DOM while rendering is actively running
  if (state.isRendering && document.getElementById('render-live-canvas')) {
    return;
  }

  const mood = getMoodProfile(state.mood);
  const plan = buildDirectorPlan(state);
  const { exportResult, isRendering, videoSettings } = state;
  const aspectClass =
    videoSettings.aspectRatio === '9:16'
      ? 'stage-vertical'
      : videoSettings.aspectRatio === '1:1'
        ? 'stage-square'
        : 'stage-landscape';

  const trackLabel =
    exportResult?.soundtrackUsed ||
    state.audioTrack?.title ||
    `${mood.name} Auto Synth`;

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
  } else if (exportResult?.blobUrl) {
    const ext = exportResult.extension || 'webm';
    const filename = buildDownloadFilename(state, ext);
    const sizeText = exportResult.size ? formatFileSize(exportResult.size) : '—';

    bodyHtml = `
      <div class="export-ready-wrap">
        <div class="render-stage ${aspectClass}">
          <video
            id="exported-video-player"
            class="exported-video-player"
            src="${exportResult.blobUrl}"
            controls
            playsinline
          ></video>
        </div>

        <div class="export-info-bar">
          <div class="export-meta-pills">
            <span class="summary-pill summary-pill-accent">${mood.emoji} ${escapeHtml(mood.name)}</span>
            <span class="summary-stat">${exportResult.width || '—'}×${exportResult.height || '—'}</span>
            <span class="summary-stat">${formatDuration(exportResult.duration)}</span>
            <span class="summary-stat">${sizeText}</span>
            <span class="summary-stat">${ext.toUpperCase()}</span>
          </div>

          <div class="export-primary-actions">
            <button type="button" class="btn btn-secondary" data-action="start-render">
              ↻ Render Again
            </button>
            <a
              href="${exportResult.blobUrl}"
              download="${escapeHtml(filename)}"
              class="btn btn-primary"
            >
              ⬇ Download Video (.${ext})
            </a>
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
        <button type="button" class="btn btn-primary" data-action="start-render">
          ▶ Start Rendering Video
        </button>
      </div>
    `;
  }

  root.innerHTML = `
    <div class="panel-card">
      <div class="step-header step-header-inline">
        <div>
          <h1 class="step-heading" id="step-4-heading">Preview &amp; Export Your Movie</h1>
          <p class="step-subtitle">
            Rendered 100% locally in your browser. Go back anytime to reorder clips, tweak mood, or swap music.
          </p>
        </div>
        <div class="organize-stats-badge">
          <span>${mood.emoji} <strong>${escapeHtml(mood.name)}</strong></span>
          <span>•</span>
          <span>${videoSettings.aspectRatio} ${videoSettings.resolution}</span>
          <span>•</span>
          <span>Seed <code>#${String(state.seed).slice(-5)}</code></span>
        </div>
      </div>

      ${bodyHtml}
    </div>
  `;
}

export function onEnterStepExport() {
  const state = getState();
  renderStepExport(state);

  // Automatically start rendering when arriving from Step 3 ("Generate Video") with no video yet
  if (
    !state.isRendering &&
    !state.exportResult?.blobUrl &&
    state.media.length > 0 &&
    !suppressAutoRenderOnce
  ) {
    startVideoRender();
  }
}

export function resetExportUiFlags() {
  suppressAutoRenderOnce = false;
}

export function initStepExport() {
  const root = document.getElementById('step-export-root');
  if (!root) return;

  root.addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;

    const action = target.dataset.action;
    if (action === 'start-render') {
      startVideoRender();
    } else if (action === 'cancel-render') {
      cancelActiveRender();
    }
  });

  renderStepExport(getState());
}