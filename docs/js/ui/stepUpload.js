/**
 * Step 1 UI — Drag & Drop + File Picker Upload Area
 */

import { getState } from '../state.js';
import {
  importMediaFiles,
  getMediaStats,
  formatFileSize,
  escapeHtml,
} from '../mediaManager.js';
import { goToStep, showToast } from './wizardNav.js';

let isIngesting = false;

function renderUploadShell() {
  const root = document.getElementById('step-upload-root');
  if (!root) return;

  root.innerHTML = `
    <div class="panel-card">
      <div class="step-header">
        <h1 class="step-heading" id="step-1-heading">Upload Your Photos &amp; Videos</h1>
        <p class="step-subtitle">
          Drop as many photos and video clips as you want. Everything stays 100% locally inside your browser.
        </p>
      </div>

      <!-- Hidden Native File Input -->
      <input
        type="file"
        id="upload-file-input"
        multiple
        accept="image/*,video/*"
        hidden
      />

      <!-- Interactive Dropzone -->
      <div
        id="upload-dropzone"
        class="dropzone"
        role="button"
        tabindex="0"
        aria-label="Click or drag and drop photos and videos here"
      >
        <div class="dropzone-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
            <polyline points="17 8 12 3 7 8"></polyline>
            <line x1="12" y1="3" x2="12" y2="15"></line>
          </svg>
        </div>
        <h2 class="dropzone-title">Drag &amp; drop photos and videos here</h2>
        <p class="dropzone-desc">
          or <span class="dropzone-link">click to browse your computer</span>
        </p>
        <div class="dropzone-meta">
          <span>JPG, PNG, WebP, GIF, MP4, WebM, MOV</span>
          <span>•</span>
          <span>No file count limit</span>
          <span>•</span>
          <span>EXIF date auto-detection</span>
        </div>
      </div>

      <!-- Ingestion Progress Bar -->
      <div id="upload-progress-wrap" class="ingest-progress-wrap" hidden>
        <div class="ingest-progress-head">
          <span id="upload-progress-label">Analyzing media files...</span>
          <span id="upload-progress-pct">0%</span>
        </div>
        <div class="progress-track">
          <div id="upload-progress-bar" class="progress-fill" style="width: 0%"></div>
        </div>
      </div>

      <!-- Live Summary of Loaded Media -->
      <div id="upload-summary-wrap" class="upload-summary" hidden></div>

      <!-- Privacy Footer Note -->
      <div class="privacy-note">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
          <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
        </svg>
        <span>
          <strong>Privacy-first:</strong> Your media is never uploaded to any server. MoodReel reads lightweight thumbnails in memory so you can work with large collections smoothly.
        </span>
      </div>
    </div>
  `;
}

async function handleIncomingFiles(files) {
  if (isIngesting || !files || files.length === 0) return;

  const progressWrap = document.getElementById('upload-progress-wrap');
  const progressLabel = document.getElementById('upload-progress-label');
  const progressPct = document.getElementById('upload-progress-pct');
  const progressBar = document.getElementById('upload-progress-bar');

  isIngesting = true;
  if (progressWrap) progressWrap.hidden = false;
  if (progressLabel) progressLabel.textContent = `Processing 0 of ${files.length} files...`;
  if (progressPct) progressPct.textContent = '0%';
  if (progressBar) progressBar.style.width = '0%';

  try {
    const { added, skipped } = await importMediaFiles(files, {
      onProgress: (done, total) => {
        const pct = Math.round((done / total) * 100);
        if (progressLabel) progressLabel.textContent = `Processing ${done} of ${total} files...`;
        if (progressPct) progressPct.textContent = `${pct}%`;
        if (progressBar) progressBar.style.width = `${pct}%`;
      },
    });

    if (added > 0) {
      showToast(
        `Added ${added} media ${added === 1 ? 'file' : 'files'}.${
          skipped > 0 ? ` (${skipped} unsupported skipped)` : ''
        }`,
        'success'
      );
    } else if (skipped > 0) {
      showToast('No supported photo or video files were found in your selection.', 'warning');
    }
  } catch (err) {
    console.error('Upload error:', err);
    showToast('Something went wrong while reading some files.', 'danger');
  } finally {
    isIngesting = false;
    if (progressWrap) progressWrap.hidden = true;
  }
}

export function renderStepUploadSummary(state = getState()) {
  const wrap = document.getElementById('upload-summary-wrap');
  if (!wrap) return;

  const { media } = state;
  if (media.length === 0) {
    wrap.hidden = true;
    wrap.innerHTML = '';
    return;
  }

  const stats = getMediaStats(media);
  const previewItems = media.slice(0, 8);
  const remaining = media.length - previewItems.length;

  const thumbsHtml = previewItems
    .map((item) => {
      const thumbContent = item.thumbUrl
        ? `<img src="${item.thumbUrl}" alt="${escapeHtml(item.name)}" loading="lazy" />`
        : `<span class="thumb-fallback">${item.type === 'video' ? 'VID' : 'IMG'}</span>`;
      const videoBadge =
        item.type === 'video' ? `<span class="mini-vid-dot" title="Video">▶</span>` : '';
      return `<div class="summary-thumb" title="${escapeHtml(item.name)}">${thumbContent}${videoBadge}</div>`;
    })
    .join('');

  const moreHtml =
    remaining > 0 ? `<div class="summary-thumb summary-more">+${remaining}</div>` : '';

  wrap.hidden = false;
  wrap.innerHTML = `
    <div class="upload-summary-top">
      <div class="upload-summary-stats">
        <span class="summary-pill summary-pill-accent">${stats.total} ${stats.total === 1 ? 'file' : 'files'} ready</span>
        <span class="summary-stat">${stats.photos} ${stats.photos === 1 ? 'photo' : 'photos'}</span>
        <span class="summary-stat">${stats.videos} ${stats.videos === 1 ? 'video' : 'videos'}</span>
        <span class="summary-stat">${formatFileSize(stats.totalBytes)} total</span>
      </div>
      <button type="button" id="btn-upload-go-organize" class="btn btn-primary btn-sm">
        Organize List &rarr;
      </button>
    </div>
    <div class="summary-thumb-strip">
      ${thumbsHtml}
      ${moreHtml}
    </div>
  `;

  const goBtn = document.getElementById('btn-upload-go-organize');
  if (goBtn) {
    goBtn.addEventListener('click', () => goToStep(2));
  }
}

export function initStepUpload() {
  renderUploadShell();

  const dropzone = document.getElementById('upload-dropzone');
  const fileInput = document.getElementById('upload-file-input');
  if (!dropzone || !fileInput) return;

  const openPicker = () => {
    if (!isIngesting) fileInput.click();
  };

  dropzone.addEventListener('click', openPicker);
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openPicker();
    }
  });

  fileInput.addEventListener('change', async (e) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      await handleIncomingFiles(files);
    }
    fileInput.value = '';
  });

  let dragDepth = 0;

  dropzone.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth += 1;
    dropzone.classList.add('is-dragover');
  });

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });

  dropzone.addEventListener('dragleave', (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      dropzone.classList.remove('is-dragover');
    }
  });

  dropzone.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropzone.classList.remove('is-dragover');
    if (e.dataTransfer?.files?.length) {
      await handleIncomingFiles(e.dataTransfer.files);
    }
  });

  renderStepUploadSummary(getState());
}