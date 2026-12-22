/**
 * Step 3 UI — Mood Selector, Soundtrack Hub & Output Format (Iteration 5.3 — MP4 Support)
 */

import {
  getState,
  updateVideoSettings,
  regenerateSeed,
} from '../state.js';
import {
  MOOD_LIST,
  getMoodProfile,
  buildDirectorPlan,
  fetchOnlineTracksForMood,
  getSynthTrackMetaList,
  createCustomSynthVariant,
  generateSynthTrack,
  createCustomAudioTrack,
  selectMood,
  selectAudioTrack,
} from '../moodEngine.js';
import { getMp4SupportInfo } from '../mp4Support.js';
import { formatDuration, escapeHtml } from '../mediaManager.js';
import { moodText, t } from '../i18n.js';
import { preserveFocus } from './focus.js';
import { showToast } from './wizardNav.js';

let activeAudioTab = 'online'; // 'online' | 'synth' | 'custom'

function createOnlineTracksState() {
  return {
    moodId: null,
    keyword: '',
    loading: false,
    loadingMore: false,
    hasMore: true,
    tracks: [],
    error: null, // translation key
  };
}

let onlineTracksState = createOnlineTracksState();
let searchDraft = null; // text typed in the search box but not submitted yet

let previewAudio = null;
let playingTrackId = null;
let loadingTrackId = null;
let activePreviewTrackId = null;
let previewRequestId = 0;
let handledErrorRequestId = -1;
const brokenTrackIds = new Set();

let savedListScrollTop = 0;

function captureListScroll() {
  const listEl = document.querySelector('#soundtrack-tab-content .track-list-scrollable');
  if (listEl) {
    savedListScrollTop = listEl.scrollTop;
  }
}

function restoreListScroll() {
  const listEl = document.querySelector('#soundtrack-tab-content .track-list-scrollable');
  if (listEl) {
    listEl.scrollTop = savedListScrollTop;
  }
}

function updateSelectedTrackBanner() {
  const activeBanner = document.getElementById('selected-track-banner');
  if (!activeBanner) return;

  const selectedTrack = getState().audioTrack;
  if (!selectedTrack || selectedTrack.source === 'none') {
    // Without an explicit choice the renderer picks a track by itself: it is not silence
    activeBanner.innerHTML = `
      <span class="audio-status-dot ${selectedTrack ? 'is-muted' : ''}"></span>
      <span><strong>${t('audio.selectedLabel')}</strong> ${t(
        selectedTrack ? 'audio.selectedNone' : 'audio.selectedAuto'
      )}</span>
    `;
    return;
  }

  const corsHint =
    selectedTrack.source === 'online'
      ? ` • ${t('audio.corsHint')}`
      : '';

  activeBanner.innerHTML = `
    <span class="audio-status-dot"></span>
    <span>
      <strong>${t('audio.selectedLabel')}</strong> ${escapeHtml(selectedTrack.title)}
      <span class="text-muted">(${escapeHtml(t(selectedTrack.provider))}) — ${t('audio.synced')}${corsHint}</span>
    </span>
  `;
}

export function syncSelectedTrackUI() {
  updateSelectedTrackBanner();

  const container = document.getElementById('soundtrack-tab-content');
  if (!container) return;

  const selectedTrack = getState().audioTrack;

  const noMusicBtn = container.querySelector('[data-action="select-no-music"]');
  if (noMusicBtn) {
    noMusicBtn.classList.toggle('is-active-choice', selectedTrack?.source === 'none');
  }

  const rows = container.querySelectorAll('.track-item[data-track-id]');
  rows.forEach((row) => {
    const id = row.dataset.trackId;
    const isSelected = selectedTrack?.id === id;
    const isPlaying = playingTrackId === id;
    const isLoading = loadingTrackId === id;
    const isBroken = brokenTrackIds.has(id);

    row.classList.toggle('is-selected', isSelected);
    row.classList.toggle('is-unavailable', isBroken);

    const playBtn = row.querySelector('.track-play-btn');
    if (playBtn) {
      playBtn.classList.toggle('is-playing', isPlaying);
      playBtn.classList.toggle('is-loading', isLoading);
      playBtn.textContent = isLoading ? '…' : isPlaying ? '■' : '▶';
      const key = isPlaying || isLoading ? 'audio.stop' : 'audio.play';
      playBtn.setAttribute('aria-label', t(`${key}Label`, { title: row.dataset.trackTitle }));
      playBtn.title = t(key);
    }

    const useBtn = row.querySelector('button[data-action="choose-track"]');
    if (useBtn) {
      useBtn.classList.toggle('btn-primary', isSelected);
      useBtn.classList.toggle('btn-secondary', !isSelected);
      useBtn.textContent = t(isSelected ? 'audio.selected' : 'audio.use');
    }

    const badgeEl = row.querySelector('.track-broken-badge');
    if (badgeEl) {
      badgeEl.hidden = !isBroken;
    }
  });
}

function getLoadMoreLabel() {
  if (onlineTracksState.loadingMore) return t('audio.loadingMore');
  return t(onlineTracksState.hasMore ? 'audio.loadMore' : 'audio.endOfCatalog');
}

function updateLoadMoreButtonOnly() {
  const btn = document.querySelector('#soundtrack-tab-content [data-action="load-more-online"]');
  if (!btn) return false;

  btn.disabled = onlineTracksState.loadingMore || !onlineTracksState.hasMore;
  btn.textContent = getLoadMoreLabel();
  return true;
}

function handlePreviewFailure(trackId, reqId) {
  if (reqId !== previewRequestId || handledErrorRequestId === reqId) return;
  handledErrorRequestId = reqId;

  const isOnline = onlineTracksState.tracks.some((track) => track.id === trackId);
  if (trackId) {
    brokenTrackIds.add(trackId);
  }
  playingTrackId = null;
  loadingTrackId = null;
  activePreviewTrackId = null;

  syncSelectedTrackUI();
  showToast(
    t(isOnline ? 'audio.previewFailed' : 'audio.previewFailedLocal'),
    'warning',
    3800
  );
}

function ensurePreviewAudio() {
  if (!previewAudio) {
    previewAudio = new Audio();
    previewAudio.preload = 'auto';

    previewAudio.addEventListener('ended', () => {
      playingTrackId = null;
      loadingTrackId = null;
      activePreviewTrackId = null;
      syncSelectedTrackUI();
    });

    previewAudio.addEventListener('error', () => {
      if (!previewAudio.getAttribute('src')) return;
      if (!activePreviewTrackId) return;
      handlePreviewFailure(activePreviewTrackId, previewRequestId);
    });
  }
  return previewAudio;
}

export function stopAudioPreview() {
  previewRequestId += 1;
  playingTrackId = null;
  loadingTrackId = null;
  activePreviewTrackId = null;

  if (previewAudio) {
    previewAudio.pause();
    previewAudio.removeAttribute('src');
  }
}

/** Forgets the previous project's catalog so the next one gets its own automatic track. */
export function resetStepMood() {
  stopAudioPreview();
  activeAudioTab = 'online';
  savedListScrollTop = 0;
  searchDraft = null;
  onlineTracksState = createOnlineTracksState();
}

async function togglePreviewTrack(track) {
  const audio = ensurePreviewAudio();

  if (playingTrackId === track.id || loadingTrackId === track.id) {
    stopAudioPreview();
    syncSelectedTrackUI();
    return;
  }

  stopAudioPreview();
  const myReqId = previewRequestId;
  loadingTrackId = track.id;
  activePreviewTrackId = track.id;
  syncSelectedTrackUI();

  try {
    let playableTrack = track;
    if (track.source === 'synth' && !track.url) {
      playableTrack = await generateSynthTrack(track);
      if (myReqId !== previewRequestId) return;

      if (getState().audioTrack?.id === playableTrack.id) {
        selectAudioTrack(playableTrack);
      }
    }

    if (myReqId !== previewRequestId) return;

    audio.src = playableTrack.url;
    await audio.play();

    if (myReqId !== previewRequestId) return;

    brokenTrackIds.delete(track.id);
    loadingTrackId = null;
    playingTrackId = playableTrack.id;
    syncSelectedTrackUI();
  } catch (err) {
    if (myReqId !== previewRequestId || err?.name === 'AbortError') return;
    console.warn('Audio preview failed:', err);
    handlePreviewFailure(track.id, myReqId);
  }
}

async function loadOnlineTracks(
  moodId,
  { keyword = onlineTracksState.keyword, append = false, forceRefresh = false } = {}
) {
  if (!append) {
    savedListScrollTop = 0;
    searchDraft = null;
  } else {
    captureListScroll();
  }

  onlineTracksState = {
    ...onlineTracksState,
    moodId,
    keyword,
    loading: !append,
    loadingMore: append,
    tracks: append ? onlineTracksState.tracks : [],
    error: null,
  };

  if (append && updateLoadMoreButtonOnly()) {
    // Keep existing list untouched while loading next page
  } else {
    renderAudioListOnly();
  }

  const { tracks, addedCount, hasMore, error, aborted } = await fetchOnlineTracksForMood(
    moodId,
    { keyword, append, forceRefresh }
  );

  if (aborted) return;
  if (getState().mood !== moodId || onlineTracksState.keyword !== keyword) return;

  if (append) {
    captureListScroll();
  }

  onlineTracksState = {
    moodId,
    keyword,
    loading: false,
    loadingMore: false,
    hasMore,
    tracks,
    error,
  };

  if (append && addedCount > 0) {
    showToast(t('audio.loadedMore', { count: addedCount }), 'success', 2200);
  } else if (append && addedCount === 0 && !error) {
    showToast(t('audio.noMoreUnique'), 'info', 2600);
  }

  if (!getState().audioTrack) {
    if (tracks.length > 0) {
      selectAudioTrack(tracks[0]);
    } else {
      const firstSynth = getSynthTrackMetaList(moodId)[0];
      if (firstSynth) selectAudioTrack(firstSynth);
    }
  }

  renderAudioListOnly({ preserveScroll: append });
}

function renderTrackCard(track, isSelected) {
  const isPlaying = playingTrackId === track.id;
  const isLoading = loadingTrackId === track.id;
  const isBroken = brokenTrackIds.has(track.id);
  const durationBadge = track.duration ? formatDuration(track.duration) : t('audio.autoFit');
  const previewKey = isPlaying || isLoading ? 'audio.stop' : 'audio.play';

  return `
    <div
      class="track-item ${isSelected ? 'is-selected' : ''} ${isBroken ? 'is-unavailable' : ''}"
      data-track-id="${escapeHtml(track.id)}"
      data-track-title="${escapeHtml(track.title)}"
    >
      <button
        type="button"
        class="track-play-btn ${isPlaying ? 'is-playing' : ''} ${isLoading ? 'is-loading' : ''}"
        data-action="preview-track"
        data-track-id="${escapeHtml(track.id)}"
        data-track-source="${track.source}"
        aria-label="${t(`${previewKey}Label`, { title: escapeHtml(track.title) })}"
        title="${t(previewKey)}"
      >
        ${isLoading ? '…' : isPlaying ? '■' : '▶'}
      </button>

      <div class="track-info" data-action="choose-track" data-track-id="${escapeHtml(track.id)}" data-track-source="${track.source}">
        <div class="track-title">${escapeHtml(track.title)}</div>
        <div class="track-meta">
          <span>${escapeHtml(t(track.artist))}</span>
          <span>•</span>
          <span>${escapeHtml(t(track.license))}</span>
          <span>•</span>
          <span>${durationBadge}</span>
          <span class="track-broken-badge" ${isBroken ? '' : 'hidden'}>• ${t('audio.unavailable')}</span>
        </div>
      </div>

      <button
        type="button"
        class="btn btn-sm ${isSelected ? 'btn-primary' : 'btn-secondary'}"
        data-action="choose-track"
        data-track-id="${escapeHtml(track.id)}"
        data-track-source="${track.source}"
      >
        ${t(isSelected ? 'audio.selected' : 'audio.use')}
      </button>
    </div>
  `;
}

function renderAudioListOnly(options) {
  const container = document.getElementById('soundtrack-tab-content');
  if (!container) return;
  preserveFocus(container, () => renderAudioList(container, options));
}

function renderAudioList(container, { preserveScroll = true } = {}) {
  if (preserveScroll) {
    captureListScroll();
  }

  updateSelectedTrackBanner();

  const state = getState();
  const selectedTrack = state.audioTrack;

  if (activeAudioTab === 'online') {
    const searchBarHtml = `
      <div class="audio-search-row">
        <div class="audio-search-input-wrap">
          <input
            type="search"
            id="online-music-search"
            class="audio-search-input"
            placeholder="${t('audio.searchPlaceholder')}"
            value="${escapeHtml(searchDraft ?? onlineTracksState.keyword)}"
            aria-label="${t('audio.searchLabel')}"
          />
          ${
            onlineTracksState.keyword
              ? `<button type="button" class="btn btn-ghost btn-sm" data-action="clear-music-search" title="${t('audio.clearSearch')}" aria-label="${t('audio.clearSearch')}">✕</button>`
              : ''
          }
          <button type="button" class="btn btn-secondary btn-sm" data-action="run-music-search">
            ${t('audio.search')}
          </button>
        </div>

        <div class="audio-search-actions">
          <span class="track-count-pill">${t('audio.tracksCount', { count: onlineTracksState.tracks.length })}</span>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            data-action="refresh-online"
            ${onlineTracksState.loading ? 'disabled' : ''}
            title="${t('audio.shuffleBatchTitle')}"
          >
            ↻ ${t('audio.shuffleBatch')}
          </button>
        </div>
      </div>
    `;

    if (onlineTracksState.loading) {
      container.innerHTML = `
        ${searchBarHtml}
        <div class="audio-loading-box">
          <div class="spinner" aria-hidden="true"></div>
          <span>
            ${
              onlineTracksState.keyword
                ? t('audio.searchingKeyword.html', { term: escapeHtml(onlineTracksState.keyword) })
                : t('audio.searchingMood.html', { term: moodText(state.mood, 'name') })
            }
          </span>
        </div>
      `;
      return;
    }

    const listHtml =
      onlineTracksState.tracks.length > 0
        ? `
          <div class="track-list track-list-scrollable">
            ${onlineTracksState.tracks
              .map((t) => renderTrackCard(t, selectedTrack?.id === t.id))
              .join('')}
          </div>
          <div class="audio-load-more-row">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-action="load-more-online"
              ${onlineTracksState.loadingMore || !onlineTracksState.hasMore ? 'disabled' : ''}
            >
              ${getLoadMoreLabel()}
            </button>
          </div>
        `
        : `
          <div class="audio-empty-note">
            <p>${escapeHtml(
              t(onlineTracksState.error || 'audio.noneLoaded', { keyword: onlineTracksState.keyword })
            )}</p>
            <div class="custom-audio-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-action="retry-online">
                ${t('audio.tryAgain')}
              </button>
              <button type="button" class="btn btn-primary btn-sm" data-action="switch-audio-tab" data-tab="synth">
                ${t('audio.useSynth')}
              </button>
            </div>
          </div>
        `;

    container.innerHTML = `${searchBarHtml}${listHtml}`;
    if (preserveScroll) restoreListScroll();
    return;
  }

  if (activeAudioTab === 'synth') {
    const synthTracks = getSynthTrackMetaList(state.mood);
    container.innerHTML = `
      <div class="audio-subbar">
        <span class="audio-subbar-text">
          ${t('audio.synthInfo')}
        </span>
        <button type="button" class="btn btn-secondary btn-sm" data-action="compose-synth">
          ✨ ${t('audio.compose')}
        </button>
      </div>
      <div class="track-list track-list-scrollable">
        ${synthTracks.map((t) => renderTrackCard(t, selectedTrack?.id === t.id)).join('')}
      </div>
    `;
    if (preserveScroll) restoreListScroll();
    return;
  }

  if (activeAudioTab === 'custom') {
    const customCard =
      selectedTrack && selectedTrack.source === 'custom'
        ? `<div class="track-list">${renderTrackCard(selectedTrack, true)}</div>`
        : '';

    container.innerHTML = `
      <div class="custom-audio-box">
        <p>${t('audio.customInfo')}</p>
        <div class="custom-audio-actions">
          <button type="button" class="btn btn-primary btn-sm" data-action="trigger-custom-audio">
            ${t('audio.chooseFile')}
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm ${selectedTrack?.source === 'none' ? 'is-active-choice' : ''}"
            data-action="select-no-music"
          >
            ${t('audio.noMusic')}
          </button>
        </div>
      </div>
      ${customCard}
    `;
  }
}

export function renderStepMood(state = getState()) {
  const root = document.getElementById('step-mood-root');
  if (!root) return;
  preserveFocus(root, () => renderMoodContent(root, state));
}

function renderMoodContent(root, state) {
  captureListScroll();
  const prevPageScroll = window.scrollY;

  const activeMood = getMoodProfile(state.mood);
  const plan = buildDirectorPlan(state);
  const settings = state.videoSettings;
  const outputFormat = settings.outputFormat || 'mp4';
  const hasVideos = state.media.some((m) => m.type === 'video');
  const hasAnyAudio = Boolean(
    (state.audioTrack && state.audioTrack.source !== 'none') ||
      (hasVideos && settings.videoAudioMode === 'mix')
  );
  const mp4Info = getMp4SupportInfo({ hasAudio: hasAnyAudio });

  const moodCardsHtml = MOOD_LIST.map((mood) => {
    const isSelected = mood.id === state.mood;
    const tagsHtml = moodText(mood.id, 'tags')
      .map((tag) => `<span class="mood-tag">${escapeHtml(tag)}</span>`)
      .join('');

    return `
      <button
        type="button"
        class="mood-card ${isSelected ? 'is-selected' : ''}"
        style="--mood-accent: ${mood.accent}"
        data-action="select-mood"
        data-mood="${mood.id}"
        aria-pressed="${isSelected}"
      >
        <div class="mood-card-top">
          <span class="mood-emoji" aria-hidden="true">${mood.emoji}</span>
          <span class="mood-check">${isSelected ? `✓ ${t('moodStep.active')}` : ''}</span>
        </div>
        <h3 class="mood-title">${moodText(mood.id, 'name')}</h3>
        <p class="mood-tagline">${moodText(mood.id, 'tagline')}</p>
        <div class="mood-pace">${moodText(mood.id, 'pace')}</div>
        <div class="mood-tags">${tagsHtml}</div>
      </button>
    `;
  }).join('');

  root.innerHTML = `
    <div class="panel-card">
      <div class="step-header">
        <h1 class="step-heading" id="step-3-heading">${t('moodStep.heading')}</h1>
        <p class="step-subtitle">
          ${t('moodStep.subtitle')}
        </p>
      </div>

      <input type="file" id="custom-audio-input" accept="audio/*" hidden />

      <!-- 1. Mood Selection Grid -->
      <div class="section-block">
        <div class="section-label-row">
          <h2 class="section-title">${t('moodStep.selectMood')}</h2>
          <span class="section-hint">${t('moodStep.selectMoodHint')}</span>
        </div>
        <div class="mood-grid">
          ${moodCardsHtml}
        </div>
      </div>

      <!-- 2. Soundtrack Hub -->
      <div class="section-block">
        <div class="section-label-row">
          <h2 class="section-title">${t('moodStep.chooseSoundtrack')}</h2>
          <div class="audio-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected="${activeAudioTab === 'online'}"
              class="audio-tab ${activeAudioTab === 'online' ? 'is-active' : ''}"
              data-action="switch-audio-tab"
              data-tab="online"
            >
              ${t('audio.tabOnline')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected="${activeAudioTab === 'synth'}"
              class="audio-tab ${activeAudioTab === 'synth' ? 'is-active' : ''}"
              data-action="switch-audio-tab"
              data-tab="synth"
            >
              ${t('audio.tabSynth')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected="${activeAudioTab === 'custom'}"
              class="audio-tab ${activeAudioTab === 'custom' ? 'is-active' : ''}"
              data-action="switch-audio-tab"
              data-tab="custom"
            >
              ${t('audio.tabCustom')}
            </button>
          </div>
        </div>

        <div id="selected-track-banner" class="selected-track-banner"></div>
        <div id="soundtrack-tab-content" class="soundtrack-panel"></div>
      </div>

      <!-- 3. Format & Director Settings -->
      <div class="section-block">
        <div class="section-label-row">
          <h2 class="section-title">${t('moodStep.format')}</h2>
          <span class="section-hint">${t('moodStep.formatHint')}</span>
        </div>

        <div class="settings-grid">
          <div class="setting-field">
            <label class="setting-label" for="setting-format">${t('settings.outputFormat')}</label>
            <select id="setting-format" class="setting-select" data-setting="outputFormat">
              <option value="mp4" ${outputFormat === 'mp4' ? 'selected' : ''}>${t('settings.mp4')}</option>
              <option value="webm" ${outputFormat === 'webm' ? 'selected' : ''}>${t('settings.webm')}</option>
            </select>
            <span class="setting-note ${outputFormat === 'mp4' ? (mp4Info.supported ? 'is-ok' : 'is-warn') : ''}">
              ${
                outputFormat === 'mp4'
                  ? mp4Info.supported
                    ? t('settings.mp4Ok')
                    : t('settings.mp4Missing')
                  : t('settings.webmNote')
              }
            </span>
          </div>

          <div class="setting-field">
            <label class="setting-label" for="setting-aspect">${t('settings.aspect')}</label>
            <select id="setting-aspect" class="setting-select" data-setting="aspectRatio">
              <option value="16:9" ${settings.aspectRatio === '16:9' ? 'selected' : ''}>${t('settings.landscape')}</option>
              <option value="9:16" ${settings.aspectRatio === '9:16' ? 'selected' : ''}>${t('settings.vertical')}</option>
              <option value="1:1" ${settings.aspectRatio === '1:1' ? 'selected' : ''}>${t('settings.square')}</option>
            </select>
          </div>

          <div class="setting-field">
            <label class="setting-label" for="setting-res">${t('settings.resolution')}</label>
            <select id="setting-res" class="setting-select" data-setting="resolution">
              <option value="720p" ${settings.resolution === '720p' ? 'selected' : ''}>${t('settings.res720')}</option>
              <option value="1080p" ${settings.resolution === '1080p' ? 'selected' : ''}>${t('settings.res1080')}</option>
            </select>
          </div>

          <div class="setting-field">
            <label class="setting-label" for="setting-fit">${t('settings.framing')}</label>
            <select id="setting-fit" class="setting-select" data-setting="fitMode">
              <option value="blur-backdrop" ${settings.fitMode === 'blur-backdrop' ? 'selected' : ''}>${t('settings.blur')}</option>
              <option value="cover" ${settings.fitMode === 'cover' ? 'selected' : ''}>${t('settings.cover')}</option>
            </select>
          </div>

          <div class="setting-field">
            <label class="setting-label" for="setting-clip-audio">${t('settings.clipAudio')}</label>
            <select id="setting-clip-audio" class="setting-select" data-setting="videoAudioMode" ${!hasVideos ? `title="${t('settings.clipAudioTitle')}"` : ''}>
              <option value="mute" ${settings.videoAudioMode === 'mute' ? 'selected' : ''}>${t('settings.mute')}</option>
              <option value="mix" ${settings.videoAudioMode === 'mix' ? 'selected' : ''}>${t('settings.mix')}</option>
            </select>
          </div>

          <div class="setting-field">
            <label class="setting-label" for="setting-max-clip">${t('settings.maxClip')}</label>
            <select id="setting-max-clip" class="setting-select" data-setting="maxClipDuration">
              <option value="4" ${Number(settings.maxClipDuration) === 4 ? 'selected' : ''}>${t('settings.maxClipSeconds', { seconds: 4 })}</option>
              <option value="8" ${Number(settings.maxClipDuration) === 8 ? 'selected' : ''}>${t('settings.maxClipSeconds', { seconds: 8 })}</option>
              <option value="15" ${Number(settings.maxClipDuration) === 15 ? 'selected' : ''}>${t('settings.maxClipSeconds', { seconds: 15 })}</option>
              <option value="0" ${Number(settings.maxClipDuration) === 0 ? 'selected' : ''}>${t('settings.maxClipFull')}</option>
            </select>
          </div>
        </div>
      </div>

      <!-- Live Director's Plan Summary -->
      <div class="director-summary">
        <div class="director-summary-main">
          <div class="director-badge">${activeMood.emoji} ${t('moodStep.blueprint')}</div>
          <div class="director-metrics">
            <span><strong>${t('common.clipsCount', { count: state.media.length })}</strong></span>
            <span>•</span>
            <span>${t('moodStep.estDuration')} <strong>${formatDuration(plan.totalDuration)}</strong></span>
            <span>•</span>
            <span>${t('moodStep.formatLabel')} <strong>${outputFormat.toUpperCase()}</strong></span>
            <span>•</span>
            <span>${t('moodStep.seedLabel')} <code>#${String(state.seed).slice(-5)}</code></span>
          </div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-action="shuffle-seed" title="${t('moodStep.shuffleSeedTitle')}">
          🎲 ${t('moodStep.shuffleSeed')}
        </button>
      </div>
    </div>
  `;

  renderAudioListOnly({ preserveScroll: true });
  if (state.currentStep === 3 && prevPageScroll > 0) {
    window.scrollTo(window.scrollX, prevPageScroll);
  }

  if (
    state.currentStep === 3 &&
    onlineTracksState.moodId !== state.mood &&
    !onlineTracksState.loading
  ) {
    loadOnlineTracks(state.mood, { keyword: '' });
  }
}

function findTrackById(trackId, source) {
  const state = getState();
  if (source === 'online') {
    return onlineTracksState.tracks.find((t) => t.id === trackId) || null;
  }
  if (source === 'synth') {
    return getSynthTrackMetaList(state.mood).find((t) => t.id === trackId) || null;
  }
  if (source === 'custom' && state.audioTrack?.id === trackId) {
    return state.audioTrack;
  }
  return null;
}

export function initStepMood() {
  const root = document.getElementById('step-mood-root');
  if (!root) return;

  root.addEventListener('click', async (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;

    const action = target.dataset.action;

    switch (action) {
      case 'select-mood': {
        const moodId = target.dataset.mood;
        if (moodId && moodId !== getState().mood) {
          stopAudioPreview();
          savedListScrollTop = 0;
          searchDraft = null;
          onlineTracksState = createOnlineTracksState();
          selectMood(moodId);
        }
        break;
      }

      case 'switch-audio-tab': {
        const nextTab = target.dataset.tab;
        if (nextTab && nextTab !== activeAudioTab) {
          activeAudioTab = nextTab;
          savedListScrollTop = 0;
          renderStepMood(getState());
        }
        break;
      }

      case 'run-music-search': {
        const input = document.getElementById('online-music-search');
        const kw = input ? input.value.trim() : '';
        stopAudioPreview();
        loadOnlineTracks(getState().mood, { keyword: kw, append: false, forceRefresh: false });
        break;
      }

      case 'clear-music-search':
        stopAudioPreview();
        loadOnlineTracks(getState().mood, { keyword: '', append: false, forceRefresh: false });
        break;

      case 'retry-online':
        stopAudioPreview();
        loadOnlineTracks(getState().mood, {
          keyword: onlineTracksState.keyword,
          append: false,
          forceRefresh: false,
        });
        break;

      case 'refresh-online':
        stopAudioPreview();
        loadOnlineTracks(getState().mood, {
          keyword: onlineTracksState.keyword,
          append: false,
          forceRefresh: true,
        });
        break;

      case 'load-more-online':
        loadOnlineTracks(getState().mood, {
          keyword: onlineTracksState.keyword,
          append: true,
        });
        break;

      case 'compose-synth': {
        const freshMeta = createCustomSynthVariant(getState().mood);
        showToast(t('audio.composed', { title: freshMeta.title }), 'success', 2400);
        savedListScrollTop = 0;
        renderAudioListOnly({ preserveScroll: false });
        break;
      }

      case 'preview-track': {
        const track = findTrackById(target.dataset.trackId, target.dataset.trackSource);
        if (track) await togglePreviewTrack(track);
        break;
      }

      case 'choose-track': {
        const track = findTrackById(target.dataset.trackId, target.dataset.trackSource);
        if (!track) return;

        if (track.source === 'synth' && !track.url) {
          try {
            showToast(t('audio.preparingSynth'), 'info', 1800);
            const ready = await generateSynthTrack(track);
            selectAudioTrack(ready);
          } catch (err) {
            showToast(err.message || t('audio.synthFailed'), 'danger');
            return;
          }
        } else {
          selectAudioTrack(track);
        }
        showToast(t('audio.trackSelected', { title: track.title }), 'success', 2000);
        break;
      }

      case 'trigger-custom-audio': {
        const input = document.getElementById('custom-audio-input');
        if (input) input.click();
        break;
      }

      case 'select-no-music':
        stopAudioPreview();
        selectAudioTrack({
          id: 'no_music',
          title: '',
          artist: '',
          mood: getState().mood,
          source: 'none',
          provider: '',
          license: '',
          duration: null,
          url: null,
          objectUrl: null,
          file: null,
        });
        showToast(t('audio.musicDisabled'), 'info', 2000);
        break;

      case 'shuffle-seed':
        regenerateSeed();
        showToast(t('moodStep.seedShuffled'), 'info', 2000);
        break;

      default:
        break;
    }
  });

  root.addEventListener('input', (e) => {
    if (e.target.id === 'online-music-search') searchDraft = e.target.value;
  });

  root.addEventListener('keydown', (e) => {
    if (e.target.id === 'online-music-search' && e.key === 'Enter') {
      e.preventDefault();
      stopAudioPreview();
      loadOnlineTracks(getState().mood, {
        keyword: e.target.value.trim(),
        append: false,
        forceRefresh: false,
      });
    }
  });

  root.addEventListener('change', async (e) => {
    const target = e.target;

    if (target.id === 'custom-audio-input') {
      const file = target.files?.[0];
      target.value = '';
      if (!file) return;

      try {
        stopAudioPreview();
        const customTrack = await createCustomAudioTrack(file);
        selectAudioTrack(customTrack);
        renderAudioListOnly({ preserveScroll: false });
        showToast(t('audio.customLoaded', { title: customTrack.title }), 'success');
      } catch (err) {
        showToast(err.message || t('audio.customFailed'), 'danger');
      }
      return;
    }

    if (target.dataset.setting) {
      const key = target.dataset.setting;
      const val = key === 'maxClipDuration' ? Number(target.value) : target.value;
      updateVideoSettings({ [key]: val });
    }
  });

  renderStepMood(getState());
}