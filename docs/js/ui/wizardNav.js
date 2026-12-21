/**
 * Wizard Navigation, Stepper, Confirmation Modal & Toast Helpers
 */

import { getState, setState, resetState } from '../state.js';

const TOTAL_STEPS = 4;

const STEP_LABELS = {
  1: 'Step 1 of 4 — Upload Media',
  2: 'Step 2 of 4 — Organize & Edit',
  3: 'Step 3 of 4 — Choose Mood & Music',
  4: 'Step 4 of 4 — Preview & Export',
};

let stepValidators = {};

/**
 * Register custom validation per step (used by Iterations 2-4).
 * Validator returns { ok: boolean, message?: string }.
 */
export function registerStepValidator(stepNumber, validatorFn) {
  stepValidators[stepNumber] = validatorFn;
}

export function showToast(message, type = 'info', durationMs = 3200) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  window.setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 180ms ease';
    window.setTimeout(() => toast.remove(), 200);
  }, durationMs);
}

export function showConfirmDialog({ title, message, confirmText = 'Confirm' }) {
  return new Promise((resolve) => {
    const modal = document.getElementById('confirm-modal');
    const titleEl = document.getElementById('confirm-modal-title');
    const msgEl = document.getElementById('confirm-modal-message');
    const btnCancel = document.getElementById('confirm-modal-cancel');
    const btnOk = document.getElementById('confirm-modal-ok');

    if (!modal) {
      resolve(window.confirm(message));
      return;
    }

    titleEl.textContent = title;
    msgEl.textContent = message;
    btnOk.textContent = confirmText;
    modal.hidden = false;

    const cleanup = (result) => {
      modal.hidden = true;
      btnCancel.removeEventListener('click', onCancel);
      btnOk.removeEventListener('click', onOk);
      modal.removeEventListener('click', onBackdrop);
      document.removeEventListener('keydown', onKeyDown);
      resolve(result);
    };

    const onCancel = () => cleanup(false);
    const onOk = () => cleanup(true);
    const onBackdrop = (e) => {
      if (e.target === modal) cleanup(false);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') cleanup(false);
    };

    btnCancel.addEventListener('click', onCancel);
    btnOk.addEventListener('click', onOk);
    modal.addEventListener('click', onBackdrop);
    document.addEventListener('keydown', onKeyDown);
    btnCancel.focus();
  });
}

export function goToStep(targetStep) {
  const state = getState();

  if (state.isRendering) {
    showToast('Please wait until rendering finishes or cancel it first.', 'warning');
    return false;
  }

  if (targetStep < 1 || targetStep > TOTAL_STEPS) return false;

  // Validate only when advancing forward
  if (targetStep > state.currentStep) {
    for (let s = state.currentStep; s < targetStep; s += 1) {
      const validator = stepValidators[s];
      if (validator) {
        const result = validator(state);
        if (!result.ok) {
          if (result.message) showToast(result.message, 'warning');
          return false;
        }
      }
    }
  }

  setState({
    currentStep: targetStep,
    maxReachedStep: Math.max(state.maxReachedStep, targetStep),
  });

  window.scrollTo({ top: 0, behavior: 'smooth' });
  return true;
}

export function renderWizardChrome(state) {
  const { currentStep, maxReachedStep, isRendering } = state;

  // Toggle visible step panels
  document.querySelectorAll('[data-step-panel]').forEach((panel) => {
    const stepNum = Number(panel.dataset.stepPanel);
    panel.hidden = stepNum !== currentStep;
  });

  // Update stepper states
  document.querySelectorAll('.stepper-item').forEach((item) => {
    const stepNum = Number(item.dataset.step);
    const btn = item.querySelector('.stepper-btn');

    item.classList.toggle('is-active', stepNum === currentStep);
    item.classList.toggle('is-completed', stepNum < currentStep);

    if (btn) {
      btn.setAttribute('aria-current', stepNum === currentStep ? 'step' : 'false');
      // Users can always jump back freely, or jump forward to any already visited step / next immediate step
      const canClick = !isRendering && (stepNum <= maxReachedStep || stepNum === currentStep + 1);
      btn.disabled = !canClick;
    }
  });

  // Update Back & Next buttons
  const btnPrev = document.getElementById('btn-prev');
  const btnNext = document.getElementById('btn-next');
  const btnNextLabel = document.getElementById('btn-next-label');
  const statusText = document.getElementById('wizard-status-text');

  if (btnPrev) {
    btnPrev.disabled = currentStep <= 1 || isRendering;
  }

  if (btnNext) {
    const isLast = currentStep >= TOTAL_STEPS;
    btnNext.hidden = isLast;
    btnNext.disabled = isRendering;
    if (btnNextLabel) {
      btnNextLabel.textContent = currentStep === 3 ? 'Generate Video' : 'Next';
    }
  }

  if (statusText) {
    statusText.textContent = STEP_LABELS[currentStep] || '';
  }
}

export function initWizardNav() {
  const btnPrev = document.getElementById('btn-prev');
  const btnNext = document.getElementById('btn-next');
  const btnReset = document.getElementById('btn-reset-project');
  const stepper = document.getElementById('wizard-stepper');

  if (btnPrev) {
    btnPrev.addEventListener('click', () => {
      goToStep(getState().currentStep - 1);
    });
  }

  if (btnNext) {
    btnNext.addEventListener('click', () => {
      goToStep(getState().currentStep + 1);
    });
  }

  if (stepper) {
    stepper.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-step-target]');
      if (!btn || btn.disabled) return;
      goToStep(Number(btn.dataset.stepTarget));
    });
  }

  if (btnReset) {
    btnReset.addEventListener('click', async () => {
      const state = getState();
      if (state.isRendering) {
        showToast('Stop rendering before resetting the project.', 'warning');
        return;
      }

      const confirmed = await showConfirmDialog({
        title: 'Reset project?',
        message:
          'This will clear all loaded photos, videos, custom order, mood settings, and generated previews. Your original files on disk will not be affected.',
        confirmText: 'Yes, Reset',
      });

      if (confirmed) {
        resetState();
        showToast('Project reset. Ready for a fresh start!', 'success');
      }
    });
  }

  renderWizardChrome(getState());
}