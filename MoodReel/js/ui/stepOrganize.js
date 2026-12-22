/**
 * Step 2 UI — Media Properties Table, Bulk Operations, Reordering,
 * Insert-Between-Items, Chronological Date Sort, Shuffle & Lightbox Preview.
 */

import { getState } from '../state.js';
import {
  importMediaFiles,
  removeMediaItem,
  removeSelectedMedia,
  moveMediaItem,
  reorderMediaItem,
  shuffleMedia,
  sortMediaByDate,
  toggleSelectItem,
  toggleSelectAll,
  clearSelection,
  updateItemCustomDuration,
  getMediaStats,
  formatFileSize,
  formatDuration,
  formatDate,
  formatDateTime,
  escapeHtml,
} from '../mediaManager.js';
import { applyTranslations, t } from '../i18n.js';
import { preserveFocus } from './focus.js';
import { goToStep, showToast, showConfirmDialog } from './wizardNav.js';

let dateSortDirection = 'asc';
let pendingInsertIndex = null;
let dragSourceIndex = null;
let activePreviewUrl = null;
let lightboxTrigger = null;

function ensureLightboxModal() {
  if (document.getElementById('media-lightbox')) return;

  const modal = document.createElement('div');
  modal.id = 'media-lightbox';
  modal.className = 'modal-backdrop';
  modal.hidden = true;
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.dataset.i18nAriaLabel = 'lightbox.label';

  modal.innerHTML = `
    <div class="lightbox-card">
      <div class="lightbox-header">
        <div class="lightbox-meta">
          <strong id="lightbox-title"></strong>
          <span id="lightbox-subtitle"></span>
        </div>
        <button type="button" id="lightbox-close" class="btn btn-ghost btn-sm" data-i18n-aria-label="lightbox.closeLabel">
          ✕ <span data-i18n="lightbox.close"></span>
        </button>
      </div>
      <div id="lightbox-body" class="lightbox-body"></div>
    </div>
  `;

  document.body.appendChild(modal);
  applyTranslations();

  const close = () => closeLightbox();
  modal.querySelector('#lightbox-close').addEventListener('click', close);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.hidden) close();
  });
}

function openLightbox(item) {
  ensureLightboxModal();
  closeLightbox();

  const modal = document.getElementById('media-lightbox');
  const titleEl = document.getElementById('lightbox-title');
  const subEl = document.getElementById('lightbox-subtitle');
  const bodyEl = document.getElementById('lightbox-body');

  activePreviewUrl = URL.createObjectURL(item.file);
  titleEl.textContent = item.name;
  const dims = item.width && item.height ? `${item.width} × ${item.height}` : t('lightbox.unknownResolution');
  subEl.textContent = `${item.format} • ${dims} • ${formatFileSize(item.size)} • ${formatDateTime(item.dateTaken)}`;

  if (item.type === 'video') {
    bodyEl.innerHTML = `<video src="${activePreviewUrl}" controls autoplay playsinline class="lightbox-media"></video>`;
  } else {
    bodyEl.innerHTML = `<img src="${activePreviewUrl}" alt="${escapeHtml(item.name)}" class="lightbox-media" />`;
  }

  lightboxTrigger = document.activeElement;
  modal.hidden = false;
  document.getElementById('lightbox-close').focus({ preventScroll: true });
}

function closeLightbox() {
  const modal = document.getElementById('media-lightbox');
  const bodyEl = document.getElementById('lightbox-body');
  if (bodyEl) {
    const vid = bodyEl.querySelector('video');
    if (vid) {
      vid.pause();
      vid.removeAttribute('src');
      vid.load();
    }
    bodyEl.innerHTML = '';
  }
  if (activePreviewUrl) {
    URL.revokeObjectURL(activePreviewUrl);
    activePreviewUrl = null;
  }
  if (modal && !modal.hidden) {
    modal.hidden = true;
    lightboxTrigger?.focus?.({ preventScroll: true });
    lightboxTrigger = null;
  }
}

function renderInsertDividerRow(insertIndex, label) {
  return `
    <tr class="insert-between-row">
      <td colspan="7">
        <div class="insert-between-inner">
          <span class="insert-between-line" aria-hidden="true"></span>
          <button
            type="button"
            class="insert-between-btn"
            data-action="insert-at"
            data-index="${insertIndex}"
            title="${t('organize.insertAtTitle', { position: insertIndex + 1 })}"
          >
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="12" y1="5" x2="12" y2="19"></line>
              <line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
            <span>${label}</span>
          </button>
          <span class="insert-between-line" aria-hidden="true"></span>
        </div>
      </td>
    </tr>
  `;
}

function renderMediaRow(item, index, total, isSelected) {
  const dims = item.width && item.height ? `${item.width} × ${item.height}` : '—';
  const name = escapeHtml(item.name);
  const thumbHtml = item.thumbUrl
    ? `<img src="${item.thumbUrl}" alt="${escapeHtml(item.name)}" loading="lazy" />`
    : `<span class="thumb-fallback">${item.type === 'video' ? 'VID' : 'IMG'}</span>`;

  const durationCell =
    item.type === 'video'
      ? `<span class="duration-pill duration-video" title="${t('organize.clipDurationTitle')}">${formatDuration(item.duration)}</span>`
      : `<div class="duration-input-wrap" title="${t('organize.customDurationTitle')}">
           <input
             type="number"
             class="duration-input"
             data-action="custom-duration"
             data-id="${item.id}"
             min="0.5"
             max="30"
             step="0.5"
             placeholder="${t('organize.auto')}"
             value="${item.customDuration ?? ''}"
             aria-label="${t('organize.customDurationLabel', { name })}"
           />
           <span class="duration-unit">s</span>
         </div>`;

  const dateBadge =
    item.dateSource === 'exif'
      ? `<span class="meta-badge meta-badge-exif" title="${t('organize.exifTitle')}">EXIF</span>`
      : `<span class="meta-badge" title="${t('organize.fileDateTitle')}">${t('organize.fileBadge')}</span>`;

  return `
    <tr
      class="media-row ${isSelected ? 'is-selected' : ''}"
      data-id="${item.id}"
      data-index="${index}"
      draggable="true"
    >
      <!-- Bulk Selection Checkbox -->
      <td class="col-check">
        <input
          type="checkbox"
          class="row-checkbox"
          data-action="toggle-select"
          data-id="${item.id}"
          ${isSelected ? 'checked' : ''}
          aria-label="${t('organize.selectItem', { name })}"
        />
      </td>

      <!-- Order Index + Up / Down Reorder Buttons -->
      <td class="col-order">
        <div class="order-controls">
          <span class="drag-handle" title="${t('organize.dragTitle')}" aria-hidden="true">⋮⋮</span>
          <span class="order-num">${index + 1}</span>
          <div class="order-arrows">
            <button
              type="button"
              class="icon-btn"
              data-action="move-up"
              data-id="${item.id}"
              data-index="${index}"
              ${index === 0 ? 'disabled' : ''}
              title="${t('organize.moveUp')}"
              aria-label="${t('organize.moveUpLabel', { name })}"
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"></polyline></svg>
            </button>
            <button
              type="button"
              class="icon-btn"
              data-action="move-down"
              data-id="${item.id}"
              data-index="${index}"
              ${index === total - 1 ? 'disabled' : ''}
              title="${t('organize.moveDown')}"
              aria-label="${t('organize.moveDownLabel', { name })}"
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
            </button>
          </div>
        </div>
      </td>

      <!-- Thumbnail Preview -->
      <td class="col-thumb">
        <button
          type="button"
          class="thumb-btn"
          data-action="preview"
          data-id="${item.id}"
          title="${t('organize.previewTitle')}"
        >
          ${thumbHtml}
          ${item.type === 'video' ? `<span class="thumb-video-tag">▶</span>` : ''}
        </button>
      </td>

      <!-- File Name & Type -->
      <td class="col-name">
        <div class="file-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
        <div class="file-sub">
          <span class="type-pill type-${item.type}">${t(item.type === 'video' ? 'common.video' : 'common.photo')}</span>
          <span class="file-format">${escapeHtml(item.format)}</span>
        </div>
      </td>

      <!-- Properties (Resolution, Size, Date) -->
      <td class="col-props">
        <div class="prop-line">
          <span>${dims}</span>
          <span class="prop-sep">•</span>
          <span>${formatFileSize(item.size)}</span>
        </div>
        <div class="prop-line prop-date" title="${formatDateTime(item.dateTaken)}">
          <span>${formatDate(item.dateTaken)}</span>
          ${dateBadge}
        </div>
      </td>

      <!-- Duration -->
      <td class="col-duration">
        ${durationCell}
      </td>

      <!-- Row Actions (Insert Below & Single Delete) -->
      <td class="col-actions">
        <div class="row-actions">
          <button
            type="button"
            class="icon-btn icon-btn-accent"
            data-action="insert-at"
            data-index="${index + 1}"
            title="${t('organize.insertBelowTitle')}"
            aria-label="${t('organize.insertBelowLabel', { name })}"
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
              <line x1="12" y1="5" x2="12" y2="19"></line>
              <line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
          </button>
          <button
            type="button"
            class="icon-btn icon-btn-danger"
            data-action="delete-single"
            data-id="${item.id}"
            title="${t('organize.deleteTitle')}"
            aria-label="${t('organize.deleteLabel', { name })}"
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="3 6 5 6 21 6"></polyline>
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>
              <path d="M10 11v6"></path>
              <path d="M14 11v6"></path>
              <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path>
            </svg>
          </button>
        </div>
      </td>
    </tr>
  `;
}

export function renderStepOrganize(state = getState()) {
  const root = document.getElementById('step-organize-root');
  if (!root) return;
  preserveFocus(root, () => renderOrganizeContent(root, state));
}

function renderOrganizeContent(root, state) {
  const { media, selectedIds } = state;
  const stats = getMediaStats(media);
  const selectedCount = selectedIds.size;
  const allSelected = media.length > 0 && selectedCount === media.length;

  const emptyStateHtml = `
    <div class="empty-table-state">
      <h3>${t('organize.emptyTitle')}</h3>
      <p>${t('organize.emptyText')}</p>
      <div class="empty-table-actions">
        <button type="button" class="btn btn-primary" data-action="add-more">
          + ${t('organize.addMedia')}
        </button>
        <button type="button" class="btn btn-secondary" data-action="go-upload">
          ${t('organize.backToDropzone')}
        </button>
      </div>
    </div>
  `;

  let rowsHtml = '';
  if (media.length > 0) {
    rowsHtml += renderInsertDividerRow(0, t('organize.insertStart'));
    media.forEach((item, idx) => {
      rowsHtml += renderMediaRow(item, idx, media.length, selectedIds.has(item.id));
      if (idx < media.length - 1) {
        rowsHtml += renderInsertDividerRow(idx + 1, t('organize.insertBetween'));
      }
    });
  }

  root.innerHTML = `
    <div class="panel-card">
      <div class="step-header step-header-inline">
        <div>
          <h1 class="step-heading" id="step-2-heading">${t('organize.heading')}</h1>
          <p class="step-subtitle">
            ${t('organize.subtitle')}
          </p>
        </div>
        <div class="organize-stats-badge">
          <span><strong>${stats.total}</strong> ${t('organize.total')}</span>
          <span>•</span>
          <span>${t('common.photosCount', { count: stats.photos })}</span>
          <span>•</span>
          <span>${t('common.videosCount', { count: stats.videos })}</span>
          <span>•</span>
          <span>${formatFileSize(stats.totalBytes)}</span>
        </div>
      </div>

      <!-- Hidden File Input for Adding / Inserting Between Rows -->
      <input
        type="file"
        id="organize-file-input"
        multiple
        accept="image/*,video/*"
        hidden
      />

      <!-- Top Table Toolbar -->
      <div class="media-toolbar">
        <div class="toolbar-left">
          ${
            selectedCount > 0
              ? `
            <div class="bulk-bar">
              <span class="bulk-count">${t('organize.selected', { count: selectedCount })}</span>
              <button type="button" class="btn btn-danger btn-sm" data-action="bulk-delete">
                ${t('organize.deleteSelected')}
              </button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="clear-selection">
                ${t('organize.deselect')}
              </button>
            </div>
          `
              : `
            <span class="toolbar-hint">
              ${t('organize.tip')}
            </span>
          `
          }
        </div>

        <div class="toolbar-right">
          <button type="button" class="btn btn-secondary btn-sm" data-action="add-more">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="12" y1="5" x2="12" y2="19"></line>
              <line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
            <span>${t('organize.addFiles')}</span>
          </button>

          <button
            type="button"
            class="btn btn-secondary btn-sm"
            data-action="sort-date"
            ${media.length < 2 ? 'disabled' : ''}
            title="${t('organize.sortTitle')}"
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="16" y1="2" x2="16" y2="6"></line>
              <line x1="8" y1="2" x2="8" y2="6"></line>
              <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
            <span>${t(dateSortDirection === 'asc' ? 'organize.sortOldest' : 'organize.sortNewest')}</span>
          </button>

          <button
            type="button"
            class="btn btn-secondary btn-sm"
            data-action="shuffle"
            ${media.length < 2 ? 'disabled' : ''}
            title="${t('organize.shuffleTitle')}"
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="16 3 21 3 21 8"></polyline>
              <line x1="4" y1="20" x2="21" y2="3"></line>
              <polyline points="21 16 21 21 16 21"></polyline>
              <line x1="15" y1="15" x2="21" y2="21"></line>
              <line x1="4" y1="4" x2="9" y2="9"></line>
            </svg>
            <span>${t('organize.shuffle')}</span>
          </button>
        </div>
      </div>

      <!-- Inline Ingestion Indicator -->
      <div id="organize-progress-wrap" class="ingest-progress-wrap" hidden>
        <div class="ingest-progress-head">
          <span id="organize-progress-label">${t('organize.inserting')}</span>
          <span id="organize-progress-pct">0%</span>
        </div>
        <div class="progress-track">
          <div id="organize-progress-bar" class="progress-fill" style="width: 0%"></div>
        </div>
      </div>

      ${
        media.length === 0
          ? emptyStateHtml
          : `
        <div class="media-table-wrap">
          <table class="media-table">
            <thead>
              <tr>
                <th class="col-check">
                  <input
                    type="checkbox"
                    id="select-all-checkbox"
                    ${allSelected ? 'checked' : ''}
                    aria-label="${t('organize.selectAll')}"
                  />
                </th>
                <th class="col-order">${t('organize.colOrder')}</th>
                <th class="col-thumb">${t('organize.colPreview')}</th>
                <th class="col-name">${t('organize.colFile')}</th>
                <th class="col-props">${t('organize.colProps')}</th>
                <th class="col-duration">${t('organize.colDuration')}</th>
                <th class="col-actions">${t('organize.colActions')}</th>
              </tr>
            </thead>
            <tbody id="media-table-body">
              ${rowsHtml}
            </tbody>
          </table>
        </div>
      `
      }
    </div>
  `;

  // Set indeterminate state on Select All checkbox when partially selected
  const selectAllEl = document.getElementById('select-all-checkbox');
  if (selectAllEl) {
    selectAllEl.indeterminate = selectedCount > 0 && selectedCount < media.length;
  }
}

function triggerFileInsert(insertIndex = null) {
  pendingInsertIndex = insertIndex;
  const input = document.getElementById('organize-file-input');
  if (input) input.click();
}

// Elements are looked up on every call because the panel may re-render during an import
function updateOrganizeProgress(done, total) {
  const wrap = document.getElementById('organize-progress-wrap');
  if (!wrap) return;
  const pct = Math.round((done / total) * 100);
  wrap.hidden = false;
  document.getElementById('organize-progress-label').textContent = t('common.processing', {
    done,
    total,
  });
  document.getElementById('organize-progress-pct').textContent = `${pct}%`;
  document.getElementById('organize-progress-bar').style.width = `${pct}%`;
}

async function handleOrganizeFileSelect(files) {
  if (!files || files.length === 0) return;

  const targetIdx = pendingInsertIndex;
  pendingInsertIndex = null;
  updateOrganizeProgress(0, files.length);

  try {
    const { added, skipped } = await importMediaFiles(files, {
      insertAt: targetIdx,
      onProgress: updateOrganizeProgress,
    });

    if (added > 0) {
      const message =
        targetIdx !== null
          ? t('organize.insertedAt', { count: added, position: targetIdx + 1 })
          : t('organize.inserted', { count: added });
      showToast(
        skipped > 0 ? `${message} ${t('upload.skipped', { count: skipped })}` : message,
        'success'
      );
    } else if (skipped > 0) {
      showToast(t('organize.noneSupported'), 'warning');
    }
  } catch (err) {
    console.error('Import error:', err);
    showToast(t('upload.error'), 'danger');
  } finally {
    const wrap = document.getElementById('organize-progress-wrap');
    if (wrap) wrap.hidden = true;
  }
}

export function initStepOrganize() {
  const root = document.getElementById('step-organize-root');
  if (!root) return;

  // Delegated click events
  root.addEventListener('click', async (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;

    const action = target.dataset.action;

    switch (action) {
      case 'add-more':
        triggerFileInsert(null);
        break;

      case 'go-upload':
        goToStep(1);
        break;

      case 'insert-at':
        triggerFileInsert(Number(target.dataset.index));
        break;

      case 'move-up':
        moveMediaItem(Number(target.dataset.index), -1);
        break;

      case 'move-down':
        moveMediaItem(Number(target.dataset.index), 1);
        break;

      case 'delete-single':
        removeMediaItem(target.dataset.id);
        showToast(t('organize.removedItem'), 'info', 2200);
        break;

      case 'bulk-delete': {
        const count = getState().selectedIds.size;
        if (count === 0) return;
        const ok = await showConfirmDialog({
          title: t('organize.confirmTitle', { count }),
          message: t('organize.confirmMessage'),
          confirmText: t('organize.confirmButton', { count }),
        });
        if (ok) {
          const removed = removeSelectedMedia();
          showToast(t('organize.removed', { count: removed }), 'success');
        }
        break;
      }

      case 'clear-selection':
        clearSelection();
        break;

      case 'shuffle':
        if (shuffleMedia()) {
          showToast(t('organize.shuffled'), 'success', 2000);
        }
        break;

      case 'sort-date':
        sortMediaByDate(dateSortDirection);
        showToast(
          t(dateSortDirection === 'asc' ? 'organize.sortedOldest' : 'organize.sortedNewest'),
          'info',
          2200
        );
        dateSortDirection = dateSortDirection === 'asc' ? 'desc' : 'asc';
        renderStepOrganize(getState());
        break;

      case 'preview': {
        const item = getState().media.find((m) => m.id === target.dataset.id);
        if (item) openLightbox(item);
        break;
      }

      default:
        break;
    }
  });

  // Delegated change events (checkboxes, file input, custom duration)
  root.addEventListener('change', async (e) => {
    const target = e.target;

    if (target.id === 'organize-file-input') {
      await handleOrganizeFileSelect(target.files);
      target.value = '';
      return;
    }

    if (target.id === 'select-all-checkbox') {
      toggleSelectAll(target.checked);
      return;
    }

    if (target.dataset.action === 'toggle-select') {
      toggleSelectItem(target.dataset.id, target.checked);
      return;
    }

    if (target.dataset.action === 'custom-duration') {
      updateItemCustomDuration(target.dataset.id, target.value);
    }
  });

  // Delegated Drag & Drop Row Reordering
  root.addEventListener('dragstart', (e) => {
    const row = e.target.closest('tr.media-row');
    if (!row) return;
    if (e.target.closest('input, button')) {
      e.preventDefault();
      return;
    }
    dragSourceIndex = Number(row.dataset.index);
    row.classList.add('is-dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(dragSourceIndex));
  });

  root.addEventListener('dragover', (e) => {
    if (dragSourceIndex === null) return;
    const row = e.target.closest('tr.media-row');
    if (!row) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    root.querySelectorAll('tr.media-row.drag-over').forEach((r) => r.classList.remove('drag-over'));
    if (Number(row.dataset.index) !== dragSourceIndex) {
      row.classList.add('drag-over');
    }
  });

  root.addEventListener('drop', (e) => {
    if (dragSourceIndex === null) return;
    const row = e.target.closest('tr.media-row');
    if (!row) return;
    e.preventDefault();
    const targetIndex = Number(row.dataset.index);
    const fromIndex = dragSourceIndex;
    dragSourceIndex = null;
    reorderMediaItem(fromIndex, targetIndex);
  });

  root.addEventListener('dragend', () => {
    dragSourceIndex = null;
    root.querySelectorAll('tr.media-row.is-dragging, tr.media-row.drag-over').forEach((r) => {
      r.classList.remove('is-dragging', 'drag-over');
    });
  });

  renderStepOrganize(getState());
}