/**
 * MoodReel Entry Point — Iteration 3 (Upload + Organize + Mood & Audio Hub)
 */

import { initTheme } from './theme.js';
import { getState, subscribe } from './state.js';
import {
  initWizardNav,
  renderWizardChrome,
  registerStepValidator,
} from './ui/wizardNav.js';
import { initStepUpload, renderStepUploadSummary } from './ui/stepUpload.js';
import { initStepOrganize, renderStepOrganize } from './ui/stepOrganize.js';
import { initStepMood, renderStepMood, stopAudioPreview } from './ui/stepMood.js';
import { clearSynthCache } from './moodEngine.js';

function renderRemainingPlaceholder() {
  const el = document.getElementById('step-export-root');
  if (!el) return;

  el.innerHTML = `
    <div class="panel-card">
      <div class="step-header">
        <h1 class="step-heading" id="step-4-heading">Preview, Remix &amp; Download</h1>
        <p class="step-subtitle">
          Watch your freshly generated video, remix a new variation, or jump back to any step to tweak.
        </p>
      </div>
      <div class="placeholder-box">
        <span class="placeholder-pill">Coming in Iterations 4 &amp; 5</span>
        <h3>Client-Side Video Renderer &amp; Player</h3>
        <p>
          In the next iteration, MoodReel will render your photos, video clips, procedural mood animations,
          and selected soundtrack directly in the browser using Canvas + Web Audio + MediaRecorder.
        </p>
      </div>
    </div>
  `;
}

function registerValidators() {
  const requireMedia = (state) => {
    if (!state.media || state.media.length === 0) {
      return {
        ok: false,
        message: 'Please add at least one photo or video before continuing.',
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
      return { ok: false, message: 'Please select a mood for your video.' };
    }
    return { ok: true };
  });
}

function bootstrap() {
  initTheme();
  initStepUpload();
  initStepOrganize();
  initStepMood();
  renderRemainingPlaceholder();
  registerValidators();
  initWizardNav();

  subscribe((state, changedKeys) => {
    renderWizardChrome(state);

    if (changedKeys.includes('reset')) {
      stopAudioPreview();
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

    if (mediaChanged || (stepChanged && state.currentStep === 1)) {
      renderStepUploadSummary(state);
    }

    if (mediaChanged || (stepChanged && state.currentStep === 2)) {
      renderStepOrganize(state);
    }

    if (moodChanged || (mediaChanged && state.currentStep === 3) || (stepChanged && state.currentStep === 3)) {
      renderStepMood(state);
    }
  });
}

document.addEventListener('DOMContentLoaded', bootstrap);