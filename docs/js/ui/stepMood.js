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
import { showToast } from './wizardNav.js';

let activeAudioTab = 'online'; // 'online' | 'synth' | 'custom'
let onlineTracksState = {
  moodId: null,
  keyword: '',
  loading: false,
  loadingMore: false,
  hasMore: true,
  tracks: [],
  error: null,
};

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
    activeBanner.innerHTML = `
      <span class="audio-status-dot is-muted"></span>
      <span><strong>Selected soundtrack:</strong> No background music (silent / original clip audio only)</span>
    `;
    return;
  }

  const corsHint =
    selectedTrack.source === 'online'
      ? ' • auto-fallback to Built-in Synth if export CORS is blocked'
      : '';

  activeBanner.innerHTML = `
    <span class="audio-status-dot"></span>
    <span>
      <strong>Selected soundtrack:</strong> ${escapeHtml(selectedTrack.title)}
      <span class="text-muted">(${escapeHtml(selectedTrack.provider)}) — auto-synced &amp; faded${corsHint}</span>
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
      const title = row.dataset.trackTitle || 'track';
      playBtn.setAttribute(
        'aria-label',
        `${isPlaying || isLoading ? 'Stop preview' : 'Play preview'} for ${title}`
      );
      playBtn.title = isPlaying || isLoading ? 'Stop preview' : 'Preview track';
    }

    const useBtn = row.querySelector('button[data-action="choose-track"]');
    if (useBtn) {
      useBtn.classList.toggle('btn-primary', isSelected);
      useBtn.classList.toggle('btn-secondary', !isSelected);
      useBtn.textContent = isSelected ? 'Selected' : 'Use Track';
    }

    const badgeEl = row.querySelector('.track-broken-badge');
    if (badgeEl) {
      badgeEl.hidden = !isBroken;
    }
  });
}

function updateLoadMoreButtonOnly() {
  const btn = document.querySelector('#soundtrack-tab-content [data-action="load-more-online"]');
  if (!btn) return false;

  btn.disabled = onlineTracksState.loadingMore || !onlineTracksState.hasMore;
  btn.textContent = onlineTracksState.loadingMore
    ? 'Loading more tracks...'
    : onlineTracksState.hasMore
      ? '+ Load More Free Tracks'
      : 'End of catalog for this query';
  return true;
}

function handlePreviewFailure(trackId, reqId) {
  if (reqId !== previewRequestId || handledErrorRequestId === reqId) return;
  handledErrorRequestId = reqId;

  if (trackId) {
    brokenTrackIds.add(trackId);
  }
  playingTrackId = null;
  loadingTrackId = null;
  activePreviewTrackId = null;

  syncSelectedTrackUI();
  showToast(
    'This Archive.org track could not be streamed right now. Marked as Unavailable — try another track or Built-in Mood Synth.',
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
    showToast(`Loaded ${addedCount} more royalty-free tracks!`, 'success', 2200);
  } else if (append && addedCount === 0 && !error) {
    showToast('No additional unique tracks on this page — try searching a keyword!', 'info', 2600);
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
  const durationBadge = track.duration ? formatDuration(track.duration) : 'Auto-fit';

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
        aria-label="${isPlaying || isLoading ? 'Stop preview' : 'Play preview'} for ${escapeHtml(track.title)}"
        title="${isPlaying || isLoading ? 'Stop preview' : 'Preview track'}"
      >
        ${isLoading ? '…' : isPlaying ? '■' : '▶'}
      </button>

      <div class="track-info" data-action="choose-track" data-track-id="${escapeHtml(track.id)}" data-track-source="${track.source}">
        <div class="track-title">${escapeHtml(track.title)}</div>
        <div class="track-meta">
          <span>${escapeHtml(track.artist)}</span>
          <span>•</span>
          <span>${escapeHtml(track.license)}</span>
          <span>•</span>
          <span>${durationBadge}</span>
          <span class="track-broken-badge" ${isBroken ? '' : 'hidden'}>• Unavailable</span>
        </div>
      </div>

      <button
        type="button"
        class="btn btn-sm ${isSelected ? 'btn-primary' : 'btn-secondary'}"
        data-action="choose-track"
        data-track-id="${escapeHtml(track.id)}"
        data-track-source="${track.source}"
      >
        ${isSelected ? 'Selected' : 'Use Track'}
      </button>
    </div>
  `;
}

function renderAudioListOnly({ preserveScroll = true } = {}) {
  const container = document.getElementById('soundtrack-tab-content');
  if (!container) return;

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
            placeholder="Search any genre or instrument (e.g. piano, guitar, synthwave, jazz, epic)..."
            value="${escapeHtml(onlineTracksState.keyword)}"
            aria-label="Search free online music by keyword"
          />
          ${
            onlineTracksState.keyword
              ? `<button type="button" class="btn btn-ghost btn-sm" data-action="clear-music-search" title="Reset to mood defaults">✕</button>`
              : ''
          }
          <button type="button" class="btn btn-secondary btn-sm" data-action="run-music-search">
            Search
          </button>
        </div>

        <div class="audio-search-actions">
          <span class="track-count-pill">${onlineTracksState.tracks.length} tracks</span>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            data-action="refresh-online"
            ${onlineTracksState.loading ? 'disabled' : ''}
            title="Fetch a shuffled batch of tracks"
          >
            ↻ Shuffle Batch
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
            Searching free Creative Commons tracks${
              onlineTracksState.keyword
                ? ` for "<strong>${escapeHtml(onlineTracksState.keyword)}</strong>"`
                : ` for <strong>${escapeHtml(getMoodProfile(state.mood).name)}</strong>`
            }...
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
              ${
                onlineTracksState.loadingMore
                  ? 'Loading more tracks...'
                  : onlineTracksState.hasMore
                    ? '+ Load More Free Tracks'
                    : 'End of catalog for this query'
              }
            </button>
          </div>
        `
        : `
          <div class="audio-empty-note">
            <p>${escapeHtml(onlineTracksState.error || 'No online tracks loaded yet.')}</p>
            <div class="custom-audio-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-action="retry-online">
                Try Again
              </button>
              <button type="button" class="btn btn-primary btn-sm" data-action="switch-audio-tab" data-tab="synth">
                Use Built-in Mood Synth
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
          Composed locally in your browser with Web Audio API — 100% offline, instant &amp; unlimited.
        </span>
        <button type="button" class="btn btn-secondary btn-sm" data-action="compose-synth">
          ✨ Compose Fresh Track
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
        <p>Upload your own MP3, WAV, OGG, or M4A soundtrack from your computer, or export without background music.</p>
        <div class="custom-audio-actions">
          <button type="button" class="btn btn-primary btn-sm" data-action="trigger-custom-audio">
            Choose Audio File
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm ${selectedTrack?.source === 'none' ? 'is-active-choice' : ''}"
            data-action="select-no-music"
          >
            No Background Music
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
    const tagsHtml = mood.tags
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
          <span class="mood-check">${isSelected ? '✓ Active' : ''}</span>
        </div>
        <h3 class="mood-title">${escapeHtml(mood.name)}</h3>
        <p class="mood-tagline">${escapeHtml(mood.tagline)}</p>
        <div class="mood-pace">${escapeHtml(mood.paceLabel)}</div>
        <div class="mood-tags">${tagsHtml}</div>
      </button>
    `;
  }).join('');

  root.innerHTML = `
    <div class="panel-card">
      <div class="step-header">
        <h1 class="step-heading" id="step-3-heading">Pick Your Mood &amp; Soundtrack</h1>
        <p class="step-subtitle">
          Choose the atmosphere of your movie. MoodReel pairs matching animations, color grading, pacing, and free music automatically.
        </p>
      </div>

      <input type="file" id="custom-audio-input" accept="audio/*" hidden />

      <!-- 1. Mood Selection Grid -->
      <div class="section-block">
        <div class="section-label-row">
          <h2 class="section-title">1. Select Video Mood</h2>
          <span class="section-hint">Controls animations, transitions, color tone &amp; pacing</span>
        </div>
        <div class="mood-grid">
          ${moodCardsHtml}
        </div>
      </div>

      <!-- 2. Soundtrack Hub -->
      <div class="section-block">
        <div class="section-label-row">
          <h2 class="section-title">2. Choose Soundtrack</h2>
          <div class="audio-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              class="audio-tab ${activeAudioTab === 'online' ? 'is-active' : ''}"
              data-action="switch-audio-tab"
              data-tab="online"
            >
              Free Online Music
            </button>
            <button
              type="button"
              role="tab"
              class="audio-tab ${activeAudioTab === 'synth' ? 'is-active' : ''}"
              data-action="switch-audio-tab"
              data-tab="synth"
            >
              Built-in Mood Synth
            </button>
            <button
              type="button"
              role="tab"
              class="audio-tab ${activeAudioTab === 'custom' ? 'is-active' : ''}"
              data-action="switch-audio-tab"
              data-tab="custom"
            >
              Upload / Silent
            </button>
          </div>
        </div>

        <div id="selected-track-banner" class="selected-track-banner"></div>
        <div id="soundtrack-tab-content" class="soundtrack-panel"></div>
      </div>

      <!-- 3. Format & Director Settings -->
      <div class="section-block">
        <div class="section-label-row">
          <h2 class="section-title">3. Video Format &amp; Framing</h2>
          <span class="section-hint">Tailor dimensions and file format for YouTube, WhatsApp, Reels, or PC</span>
        </div>

        <div class="settings-grid">
          <div class="setting-field">
            <label class="setting-label" for="setting-format">Output Format</label>
            <select id="setting-format" class="setting-select" data-setting="outputFormat">
              <option value="mp4" ${outputFormat === 'mp4' ? 'selected' : ''}>MP4 — Universal (WhatsApp / Reels / Mac / PC)</option>
              <option value="webm" ${outputFormat === 'webm' ? 'selected' : ''}>WebM — Open Web Format (Smaller file)</option>
            </select>
            <span class="setting-note ${outputFormat === 'mp4' ? (mp4Info.supported ? 'is-ok' : 'is-warn') : ''}">
              ${
                outputFormat === 'mp4'
                  ? mp4Info.supported
                    ? '✓ Native MP4 recording supported by this browser'
                    : '⚠ Native MP4 unavailable here — will fall back to WebM'
                  : 'Open web format; switch to MP4 anytime for universal sharing'
              }
            </span>
          </div>

          <div class="setting-field">
            <label class="setting-label" for="setting-aspect">Aspect Ratio</label>
            <select id="setting-aspect" class="setting-select" data-setting="aspectRatio">
              <option value="16:9" ${settings.aspectRatio === '16:9' ? 'selected' : ''}>16:9 — Landscape (YouTube / TV)</option>
              <option value="9:16" ${settings.aspectRatio === '9:16' ? 'selected' : ''}>9:16 — Vertical (Reels / TikTok)</option>
              <option value="1:1" ${settings.aspectRatio === '1:1' ? 'selected' : ''}>1:1 — Square (Instagram)</option>
            </select>
          </div>

          <div class="setting-field">
            <label class="setting-label" for="setting-res">Resolution</label>
            <select id="setting-res" class="setting-select" data-setting="resolution">
              <option value="720p" ${settings.resolution === '720p' ? 'selected' : ''}>720p HD (Faster render)</option>
              <option value="1080p" ${settings.resolution === '1080p' ? 'selected' : ''}>1080p Full HD (Sharpest)</option>
            </select>
          </div>

          <div class="setting-field">
            <label class="setting-label" for="setting-fit">Photo Framing</label>
            <select id="setting-fit" class="setting-select" data-setting="fitMode">
              <option value="blur-backdrop" ${settings.fitMode === 'blur-backdrop' ? 'selected' : ''}>Blurred Backdrop (No cropping)</option>
              <option value="cover" ${settings.fitMode === 'cover' ? 'selected' : ''}>Fill &amp; Crop (Edge-to-edge)</option>
            </select>
          </div>

          <div class="setting-field">
            <label class="setting-label" for="setting-clip-audio">Original Video Clip Audio</label>
            <select id="setting-clip-audio" class="setting-select" data-setting="videoAudioMode" ${!hasVideos ? 'title="Applies when video clips are included"' : ''}>
              <option value="mute" ${settings.videoAudioMode === 'mute' ? 'selected' : ''}>Mute clip audio (Music only)</option>
              <option value="mix" ${settings.videoAudioMode === 'mix' ? 'selected' : ''}>Mix clip audio with music</option>
            </select>
          </div>

          <div class="setting-field">
            <label class="setting-label" for="setting-max-clip">Max Video Clip Length</label>
            <select id="setting-max-clip" class="setting-select" data-setting="maxClipDuration">
              <option value="4" ${Number(settings.maxClipDuration) === 4 ? 'selected' : ''}>Up to 4 seconds / clip</option>
              <option value="8" ${Number(settings.maxClipDuration) === 8 ? 'selected' : ''}>Up to 8 seconds / clip</option>
              <option value="15" ${Number(settings.maxClipDuration) === 15 ? 'selected' : ''}>Up to 15 seconds / clip</option>
              <option value="0" ${Number(settings.maxClipDuration) === 0 ? 'selected' : ''}>Full video clip length</option>
            </select>
          </div>
        </div>
      </div>

      <!-- Live Director's Plan Summary -->
      <div class="director-summary">
        <div class="director-summary-main">
          <div class="director-badge">${activeMood.emoji} Director's Blueprint</div>
          <div class="director-metrics">
            <span><strong>${state.media.length}</strong> clips</span>
            <span>•</span>
            <span>Est. duration: <strong>${formatDuration(plan.totalDuration)}</strong></span>
            <span>•</span>
            <span>Format: <strong>${outputFormat.toUpperCase()}</strong></span>
            <span>•</span>
            <span>Variation Seed: <code>#${String(state.seed).slice(-5)}</code></span>
          </div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-action="shuffle-seed" title="Generate a fresh random sequence of transitions and timing">
          🎲 Shuffle Vibe Seed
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
          onlineTracksState = {
            moodId: null,
            keyword: '',
            loading: false,
            loadingMore: false,
            hasMore: true,
            tracks: [],
            error: null,
          };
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
        showToast(`Composed "${freshMeta.title}"! Click ▶ to listen.`, 'success', 2400);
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
            showToast('Preparing Built-in Studio Synth track...', 'info', 1800);
            const ready = await generateSynthTrack(track);
            selectAudioTrack(ready);
          } catch (err) {
            showToast(err.message || 'Could not generate synth audio.', 'danger');
            return;
          }
        } else {
          selectAudioTrack(track);
        }
        showToast(`Selected soundtrack: ${track.title}`, 'success', 2000);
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
          title: 'No Background Music',
          artist: '',
          mood: getState().mood,
          source: 'none',
          provider: 'Silent',
          license: '',
          duration: null,
          url: null,
          objectUrl: null,
          file: null,
        });
        showToast('Background music disabled.', 'info', 2000);
        break;

      case 'shuffle-seed':
        regenerateSeed();
        showToast('Generated a fresh procedural pacing & animation seed!', 'info', 2000);
        break;

      default:
        break;
    }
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
        showToast(`Loaded custom audio: ${customTrack.title}`, 'success');
      } catch (err) {
        showToast(err.message || 'Could not load audio file.', 'danger');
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