/**
 * Step 4 UI — Iteration 5.3 Complete Remix Studio with MP4/WebM Support
 */

import {
  getState,
  setState,
  regenerateSeed,
  resetState,
  updateVideoSettings,
} from '../state.js';
import { getMoodProfile, buildDirectorPlan, pickRemixTrack } from '../moodEngine.js';
import { getMp4SupportInfo } from '../mp4Support.js';
import { renderMoodReelVideo } from '../renderer.js';
import { formatDuration, formatFileSize, escapeHtml } from '../mediaManager.js';
import { applyTranslations, moodText, t } from '../i18n.js';
import { goToStep, showToast, showConfirmDialog } from './wizardNav.js';

const MAX_SAVED_TAKES = 4;

let activeRenderJob = null;
let suppressAutoRenderOnce = false;
let swapMusicOnRemix = true;
let renderTakes = [];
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
  return renderTakes.find((take) => take.id === activeTakeId) || renderTakes[0];
}

function pushRenderTake(take) {
  renderTakes.unshift(take);
  activeTakeId = take.id;

  while (renderTakes.length > MAX_SAVED_TAKES) {
    const evicted = renderTakes.pop();
    if (evicted?.blobUrl) {
      URL.revokeObjectURL(evicted.blobUrl);
    }
  }
}

function getSoundtrackLabel(take) {
  if (take.soundtrackStatus === 'fallback') {
    return t('export.autoFallback', { title: take.soundtrackUsed });
  }
  if (take.soundtrackStatus === 'unavailable') return t('export.audioUnavailable');
  return take.soundtrackUsed || t('export.silent');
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
  if (badgeEl) badgeEl.textContent = t('export.recBadge', { index: clipIndex, total: clipCount });
}

function updateLiveStatusText(message) {
  const statusEl = document.getElementById('render-status-text');
  if (statusEl) statusEl.textContent = message;
}

export async function startVideoRender() {
  const state = getState();
  if (state.isRendering || activeRenderJob) return;
  if (!state.media || state.media.length === 0) {
    showToast(t('export.needMedia'), 'warning');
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
  const preferredFormat = snapshotState.videoSettings?.outputFormat || 'mp4';

  const job = renderMoodReelVideo(snapshotState, {
    previewCanvas,
    onStatus: (msg) => updateLiveStatusText(msg),
    onProgress: (info) => updateLiveProgressUI(info),
  });
  activeRenderJob = job;

  try {
    const result = await job.promise;
    activeRenderJob = null;

    const actualExt =
      result.extension ||
      (String(result.mimeType || '').toLowerCase().includes('mp4') ? 'mp4' : 'webm');
    const usedFormatFallback = Boolean(
      result.usedFormatFallback || (preferredFormat === 'mp4' && actualExt !== 'mp4')
    );

    takeCounter += 1;
    const newTake = {
      id: `take_${Date.now()}_${takeCounter}`,
      number: takeCounter,
      blobUrl: result.blobUrl,
      mimeType: result.mimeType,
      extension: actualExt,
      preferredFormat,
      usedFormatFallback,
      duration: result.duration,
      size: result.blob?.size || 0,
      width: result.width,
      height: result.height,
      moodId: mood.id,
      moodEmoji: mood.emoji,
      seed: result.seed,
      soundtrackUsed: result.soundtrackUsed,
      soundtrackStatus: result.soundtrackStatus,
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
        usedFormatFallback: newTake.usedFormatFallback,
        duration: newTake.duration,
        size: newTake.size,
        width: newTake.width,
        height: newTake.height,
        soundtrackUsed: newTake.soundtrackUsed,
        isStale: false,
      },
    });

    const notes = [];
    if (result.soundtrackStatus === 'fallback') {
      notes.push(t('export.noteSynth'));
    }
    if (usedFormatFallback) {
      notes.push(t('export.noteWebm'));
    }

    if (notes.length > 0) {
      showToast(t('export.readyNotes', { number: newTake.number, notes: notes.join('; ') }), 'info', 4800);
    } else {
      showToast(
        t('export.ready', { number: newTake.number, ext: newTake.extension }),
        'success'
      );
    }
  } catch (err) {
    activeRenderJob = null;

    if (err?.name === 'AbortError') {
      suppressAutoRenderOnce = true;
      setState({ isRendering: false, renderProgress: 0 });
      showToast(t('export.cancelled'), 'info', 2400);
    } else {
      console.error('Render failed:', err);
      suppressAutoRenderOnce = true;
      setState({ isRendering: false, renderProgress: 0 });
      showToast(err?.message || t('export.failed'), 'danger', 4500);
    }
  }
}

async function handleRemixVideo() {
  const state = getState();
  if (state.isRendering) return;

  regenerateSeed();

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
      ? t('export.remixingTrack', { title: swappedTitle })
      : t('export.remixing'),
    'info',
    2600
  );

  await startVideoRender();
}

export function renderStepExport(state = getState()) {
  const root = document.getElementById('step-export-root');
  if (!root) return;

  if (state.isRendering && document.getElementById('render-live-canvas')) {
    return;
  }

  const mood = getMoodProfile(state.mood);
  const plan = buildDirectorPlan(state);
  const { exportResult, isRendering, videoSettings } = state;
  const preferredFormat = videoSettings.outputFormat || 'mp4';
  const hasVideos = state.media.some((m) => m.type === 'video');
  const hasAnyAudio = Boolean(
    (state.audioTrack && state.audioTrack.source !== 'none') ||
      (hasVideos && videoSettings.videoAudioMode === 'mix')
  );
  const mp4Info = getMp4SupportInfo({ hasAudio: hasAnyAudio });
  const activeTake = getActiveTake();

  const stageAspect = activeTake && !isRendering ? activeTake.aspectRatio : videoSettings.aspectRatio;
  const aspectClass =
    stageAspect === '9:16'
      ? 'stage-vertical'
      : stageAspect === '1:1'
        ? 'stage-square'
        : 'stage-landscape';

  const moodName = moodText(mood.id, 'name');
  const trackLabel =
    state.audioTrack?.source === 'none'
      ? t('export.silent')
      : state.audioTrack?.title || t('export.autoSynth', { mood: moodName });
  const canSwapMusic =
    state.audioTrack?.source !== 'custom' && state.audioTrack?.source !== 'none';

  const staleBannerHtml =
    !isRendering && activeTake && exportResult?.isStale
      ? `
      <div class="stale-banner" role="status">
        <div class="stale-banner-text">
          ${t('export.stale.html', { number: activeTake.number })}
        </div>
        <button type="button" class="btn btn-primary btn-sm" data-action="start-render">
          ↻ ${t('export.rerender')}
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
          <div id="render-live-badge" class="render-live-badge">${t('export.preparing')}</div>
        </div>

        <div class="render-progress-card">
          <div class="render-progress-top">
            <span id="render-status-text" class="render-status-text">${t('export.initializing')}</span>
            <div class="render-progress-nums">
              <span id="render-progress-time">0s / ${formatDuration(plan.totalDuration)}</span>
              <strong id="render-progress-pct">0%</strong>
            </div>
          </div>
          <div class="progress-track">
            <div id="render-progress-bar" class="progress-fill" style="width: 0%"></div>
          </div>
          <div class="render-progress-footer">
            <span class="render-tip" data-i18n="export.keepVisible"></span>
            <button type="button" class="btn btn-danger btn-sm" data-action="cancel-render" data-i18n="export.cancel"></button>
          </div>
        </div>
      </div>
    `;
  } else if (activeTake) {
    const filename = buildDownloadFilename(activeTake);
    const sizeText = activeTake.size ? formatFileSize(activeTake.size) : '—';
    const extUpper = (activeTake.extension || 'webm').toUpperCase();

    const takesSwitcherHtml =
      renderTakes.length > 1
        ? `
        <div class="takes-bar">
          <span class="takes-label">${t('export.takesLabel')}</span>
          <div class="takes-pills">
            ${renderTakes
              .map(
                (take) => `
              <button
                type="button"
                class="take-pill ${take.id === activeTake.id ? 'is-active' : ''}"
                data-action="select-take"
                data-take-id="${take.id}"
                title="${t('export.seed')} #${String(take.seed).slice(-5)} • ${(take.extension || 'webm').toUpperCase()} • ${escapeHtml(getSoundtrackLabel(take))}"
              >
                ${take.moodEmoji} ${t('export.take', { number: take.number })} (${(take.extension || 'webm').toUpperCase()})
              </button>
            `
              )
              .join('')}
          </div>
        </div>
      `
        : '';

    const fallbackNoteHtml = activeTake.usedFormatFallback
      ? `
        <div class="format-fallback-note">
          ${t('export.fallback.html')}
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
                ${activeTake.moodEmoji} ${t('export.take', { number: activeTake.number })} • ${moodText(activeTake.moodId, 'name')}
              </span>
              <span class="summary-stat">${activeTake.width || '—'}×${activeTake.height || '—'}</span>
              <span class="summary-stat">${formatDuration(activeTake.duration)}</span>
              <span class="summary-stat">${sizeText}</span>
              <span class="summary-stat">${extUpper}</span>
            </div>
            <div class="export-track-line">
              🎵 ${t('export.soundtrack')} <strong>${escapeHtml(getSoundtrackLabel(activeTake))}</strong>
              <span class="prop-sep">•</span>
              ${t('export.seed')} <code>#${String(activeTake.seed).slice(-5)}</code>
            </div>
            ${fallbackNoteHtml}
          </div>

          <div class="export-primary-actions">
            <button
              type="button"
              class="btn btn-secondary"
              data-action="remix-video"
              title="${t('export.remixTitle')}"
            >
              🎲 ${t('export.remix')}
            </button>
            <a
              href="${activeTake.blobUrl}"
              download="${escapeHtml(filename)}"
              class="btn btn-primary"
            >
              ⬇ ${t('export.download', { ext: activeTake.extension || 'webm' })}
            </a>
          </div>
        </div>

        <div class="post-export-toolbar">
          <div class="post-export-left">
            <label class="remix-toggle ${!canSwapMusic ? 'is-disabled' : ''}">
              <input
                type="checkbox"
                id="remix-swap-music"
                ${swapMusicOnRemix && canSwapMusic ? 'checked' : ''}
                ${!canSwapMusic ? 'disabled' : ''}
              />
              <span>
                ${t('export.swapMusic.html')}
                ${!canSwapMusic ? t('export.swapLocked') : ''}
              </span>
            </label>

            <label class="inline-format-picker" for="export-format-select">
              <span>${t('export.nextFormat')}</span>
              <select
                id="export-format-select"
                class="setting-select setting-select-compact"
                data-action="change-output-format"
              >
                <option value="mp4" ${preferredFormat === 'mp4' ? 'selected' : ''}>${mp4Info.supported ? 'MP4' : t('export.mp4Fallback')}</option>
                <option value="webm" ${preferredFormat === 'webm' ? 'selected' : ''}>WebM</option>
              </select>
            </label>
          </div>

          <div class="quick-edit-links">
            <button type="button" class="btn btn-ghost btn-sm" data-action="edit-organize">
              ← ${t('export.editOrganize')}
            </button>
            <button type="button" class="btn btn-ghost btn-sm" data-action="edit-mood">
              ← ${t('export.editMood')}
            </button>
            <button type="button" class="btn btn-ghost btn-sm btn-danger-ghost" data-action="start-over">
              ↺ ${t('export.startNew')}
            </button>
          </div>
        </div>
      </div>
    `;
  } else {
    bodyHtml = `
      <div class="render-idle-card">
        <div class="render-idle-icon" aria-hidden="true">${mood.emoji}</div>
        <h2>${t('export.idleTitle', { mood: moodName })}</h2>
        <p>
          ${t('export.idleText.html', {
            count: state.media.length,
            format: `${videoSettings.aspectRatio} (${videoSettings.resolution}) • ${preferredFormat.toUpperCase()}`,
            duration: formatDuration(plan.totalDuration),
            track: escapeHtml(trackLabel),
          })}
        </p>

        <div class="idle-format-row">
          <label class="inline-format-picker" for="idle-format-select">
            <span>${t('export.outputFormat')}</span>
            <select
              id="idle-format-select"
              class="setting-select setting-select-compact"
              data-action="change-output-format"
            >
              <option value="mp4" ${preferredFormat === 'mp4' ? 'selected' : ''}>${t('export.mp4Universal')}</option>
              <option value="webm" ${preferredFormat === 'webm' ? 'selected' : ''}>${t('export.webmOpen')}</option>
            </select>
          </label>
          ${
            preferredFormat === 'mp4' && !mp4Info.supported
              ? `<span class="setting-note is-warn">${t('export.mp4Unavailable')}</span>`
              : ''
          }
        </div>

        <div class="empty-table-actions">
          <button type="button" class="btn btn-primary" data-action="start-render">
            ▶ ${t('export.start')}
          </button>
          <button type="button" class="btn btn-secondary" data-action="edit-mood">
            ← ${t('export.adjustMood')}
          </button>
        </div>
      </div>
    `;
  }

  root.innerHTML = `
    <div class="panel-card">
      <div class="step-header step-header-inline">
        <div>
          <h1 class="step-heading" id="step-4-heading" data-i18n="export.heading"></h1>
          <p class="step-subtitle" data-i18n="export.subtitle"></p>
        </div>
        <div class="organize-stats-badge">
          <span>${mood.emoji} <strong data-i18n="mood.${mood.id}.name"></strong></span>
          <span>•</span>
          <span>${videoSettings.aspectRatio} ${videoSettings.resolution} • ${preferredFormat.toUpperCase()}</span>
          <span>•</span>
          <span>${t('common.clipsCount', { count: state.media.length })}</span>
        </div>
      </div>

      ${bodyHtml}
    </div>
  `;
  applyTranslations(root);
}

export function onEnterStepExport() {
  const state = getState();
  renderStepExport(state);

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
        const found = renderTakes.find((take) => take.id === takeId);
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
          title: t('export.newTitle'),
          message: t('export.newMessage'),
          confirmText: t('export.newConfirm'),
        });
        if (confirmed) {
          resetState();
          showToast(t('export.newDone'), 'success');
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
      return;
    }

    if (e.target.dataset.action === 'change-output-format') {
      const nextFormat = e.target.value === 'webm' ? 'webm' : 'mp4';
      updateVideoSettings({ outputFormat: nextFormat });
      if (renderTakes.length > 0) {
        showToast(
          t('export.formatSet', { format: nextFormat.toUpperCase() }),
          'info',
          3200
        );
      }
    }
  });

  renderStepExport(getState());
}