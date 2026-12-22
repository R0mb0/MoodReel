/**
 * MoodReel Entry Point — Iteration 5.2
 */

import { initTheme } from './theme.js';
import { initLanguage, onLanguageChange, t } from './i18n.js';
import { getState, subscribe } from './state.js';
import {
  initWizardNav,
  renderWizardChrome,
  registerStepValidator,
} from './ui/wizardNav.js';
import { initStepUpload, renderStepUploadSummary } from './ui/stepUpload.js';
import { initStepOrganize, renderStepOrganize } from './ui/stepOrganize.js';
import {
  initStepMood,
  renderStepMood,
  resetStepMood,
  syncSelectedTrackUI,
  stopAudioPreview,
} from './ui/stepMood.js';
import {
  initStepExport,
  renderStepExport,
  onEnterStepExport,
  cancelActiveRender,
  clearRenderTakes,
} from './ui/stepExport.js';
import { clearSynthCache } from './moodEngine.js';

function registerValidators() {
  const requireMedia = (state) => {
    if (!state.media || state.media.length === 0) {
      return {
        ok: false,
        message: t('nav.needMedia'),
      };
    }
    return { ok: true };
  };

  registerStepValidator(1, requireMedia);
  registerStepValidator(2, requireMedia);
  registerStepValidator(3, (state) => {
    const mediaCheck = requireMedia(state);
    if (!mediaCheck.ok) return mediaCheck;
    if (!state.mood) {
      return { ok: false, message: t('nav.needMood') };
    }
    return { ok: true };
  });
}

/** Re-renders everything built from JS templates (static markup is handled by i18n.js). */
function renderAll() {
  const state = getState();
  renderWizardChrome(state);
  renderStepUploadSummary(state);
  renderStepOrganize(state);
  renderStepMood(state);
  renderStepExport(state);
}

/** The project lives only in memory: avoid losing it to a stray file drop or an accidental reload. */
function protectProject() {
  window.addEventListener('dragover', (e) => {
    if (e.defaultPrevented || !e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'none';
  });
  window.addEventListener('drop', (e) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  });
  window.addEventListener('beforeunload', (e) => {
    if (getState().media.length > 0) e.preventDefault();
  });
}

function bootstrap() {
  initTheme();
  initLanguage();
  initStepUpload();
  initStepOrganize();
  initStepMood();
  initStepExport();
  registerValidators();
  initWizardNav();
  protectProject();
  onLanguageChange(renderAll);

  subscribe((state, changedKeys) => {
    renderWizardChrome(state);

    if (changedKeys.includes('reset')) {
      cancelActiveRender();
      clearRenderTakes();
      resetStepMood();
      clearSynthCache();
    }

    const stepChanged = changedKeys.includes('currentStep');
    if (stepChanged && state.currentStep !== 3) {
      stopAudioPreview();
    }

    const mediaChanged =
      changedKeys.includes('media') ||
      changedKeys.includes('selectedIds') ||
      changedKeys.includes('reset');

    const moodChanged =
      changedKeys.includes('mood') ||
      changedKeys.includes('audioTrack') ||
      changedKeys.includes('videoSettings') ||
      changedKeys.includes('seed') ||
      changedKeys.includes('reset');

    const exportChanged =
      changedKeys.includes('isRendering') ||
      changedKeys.includes('exportResult') ||
      changedKeys.includes('reset');

    if (mediaChanged || (stepChanged && state.currentStep === 1)) {
      renderStepUploadSummary(state);
    }

    if (mediaChanged || (stepChanged && state.currentStep === 2)) {
      renderStepOrganize(state);
    }

    const onlyTrackOrExportChanged = changedKeys.every(
      (k) => k === 'audioTrack' || k === 'exportResult'
    );

    if (
      state.currentStep === 3 &&
      !stepChanged &&
      !mediaChanged &&
      onlyTrackOrExportChanged &&
      changedKeys.includes('audioTrack')
    ) {
      syncSelectedTrackUI();
    } else if (
      moodChanged ||
      (mediaChanged && state.currentStep === 3) ||
      (stepChanged && state.currentStep === 3)
    ) {
      renderStepMood(state);
    }

    if (stepChanged && state.currentStep === 4) {
      onEnterStepExport();
    } else if ((exportChanged || moodChanged || mediaChanged) && state.currentStep === 4) {
      renderStepExport(state);
    }
  });
}

document.addEventListener('DOMContentLoaded', bootstrap);