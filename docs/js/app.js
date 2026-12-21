/**
 * MoodReel Entry Point — Iteration 2 (Upload + Organize Media Table)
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

function renderRemainingPlaceholders() {
  const placeholders = [
    {
      id: 'step-mood-root',
      headingId: 'step-3-heading',
      title: 'Pick Your Mood & Soundtrack',
      subtitle:
        'Choose the vibe and let MoodReel match pacing, visual animations, and royalty-free music.',
      badge: 'Coming in Iteration 3',
      boxTitle: 'Mood Profiles & Audio Selector',
      boxText:
        'Select from Romantic, Happy, Action, Intense, Nostalgic, or Chill presets, choose aspect ratio (16:9, 9:16, 1:1), and preview matching free music.',
    },
    {
      id: 'step-export-root',
      headingId: 'step-4-heading',
      title: 'Preview, Remix & Download',
      subtitle:
        'Watch your freshly generated video, remix a new variation, or jump back to any step to tweak.',
      badge: 'Coming in Iterations 4 & 5',
      boxTitle: 'Client-Side Video Renderer & Player',
      boxText:
        'Renders procedural animations synced to audio directly in your browser, with non-destructive Back navigation, Remix button, Download, and Reset.',
    },
  ];

  for (const step of placeholders) {
    const el = document.getElementById(step.id);
    if (!el) continue;

    el.innerHTML = `
      <div class="panel-card">
        <div class="step-header">
          <h1 class="step-heading" id="${step.headingId}">${step.title}</h1>
          <p class="step-subtitle">${step.subtitle}</p>
        </div>
        <div class="placeholder-box">
          <span class="placeholder-pill">${step.badge}</span>
          <h3>${step.boxTitle}</h3>
          <p>${step.boxText}</p>
        </div>
      </div>
    `;
  }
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
}

function bootstrap() {
  initTheme();
  initStepUpload();
  initStepOrganize();
  renderRemainingPlaceholders();
  registerValidators();
  initWizardNav();

  subscribe((state, changedKeys) => {
    renderWizardChrome(state);

    const mediaChanged =
      changedKeys.includes('media') ||
      changedKeys.includes('selectedIds') ||
      changedKeys.includes('reset');
    const stepChanged = changedKeys.includes('currentStep');

    if (mediaChanged || (stepChanged && state.currentStep === 1)) {
      renderStepUploadSummary(state);
    }

    if (mediaChanged || (stepChanged && state.currentStep === 2)) {
      renderStepOrganize(state);
    }
  });
}

document.addEventListener('DOMContentLoaded', bootstrap);