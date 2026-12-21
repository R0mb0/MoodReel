/**
 * MoodReel Entry Point — Iteration 1 (Foundation & Wizard Shell)
 */

import { initTheme } from './theme.js';
import { getState, subscribe } from './state.js';
import { initWizardNav, renderWizardChrome } from './ui/wizardNav.js';

function renderIterationPlaceholders() {
  const mountPoints = [
    {
      id: 'step-upload-root',
      headingId: 'step-1-heading',
      title: 'Upload Your Photos & Videos',
      subtitle:
        'Everything stays 100% on your device. No server uploads, no artificial file count caps.',
      badge: 'Coming in Iteration 2',
      boxTitle: 'Drag & Drop Media Importer',
      boxText:
        'In the next iteration, this area will accept unlimited photos and video clips via drag-and-drop or file dialog, reading EXIF dates and generating memory-safe thumbnails.',
    },
    {
      id: 'step-organize-root',
      headingId: 'step-2-heading',
      title: 'Organize & Curate Your Media',
      subtitle:
        'Review properties, reorder items, insert files between any two rows, shuffle, or bulk delete.',
      badge: 'Coming in Iteration 2',
      boxTitle: 'Interactive Media Table',
      boxText:
        'Includes multi-select checkboxes for bulk actions, single-item delete, up/down sorting, insert-between buttons, date sorting, and one-click shuffle.',
    },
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

  for (const step of mountPoints) {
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

function bootstrap() {
  initTheme();
  renderIterationPlaceholders();
  initWizardNav();

  // Keep wizard chrome synced with global state
  subscribe((state) => {
    renderWizardChrome(state);
  });
}

document.addEventListener('DOMContentLoaded', bootstrap);