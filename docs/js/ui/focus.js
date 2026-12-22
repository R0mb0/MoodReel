/**
 * Keeps keyboard focus on the same logical control when a panel is re-rendered.
 */

const IDENTITY_KEYS = ['mood', 'tab', 'trackId', 'takeId'];

function describeElement(el) {
  if (el.id) return `#${CSS.escape(el.id)}`;
  const { action, id, index } = el.dataset;
  if (!action) return null;

  let selector = `${el.tagName.toLowerCase()}[data-action="${CSS.escape(action)}"]`;
  if (id) selector += `[data-id="${CSS.escape(id)}"]`;
  else if (index) selector += `[data-index="${CSS.escape(index)}"]`;

  for (const key of IDENTITY_KEYS) {
    if (el.dataset[key]) {
      const attr = key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      selector += `[data-${attr}="${CSS.escape(el.dataset[key])}"]`;
    }
  }
  return selector;
}

export function preserveFocus(root, update) {
  const active = document.activeElement;
  const selector = active && root.contains(active) ? describeElement(active) : null;
  const caret = selector && active.type === 'search' ? active.selectionStart : null;

  update();

  if (!selector) return;
  const next = root.querySelector(selector);
  if (!next) return;
  next.focus({ preventScroll: true });
  if (caret !== null) next.setSelectionRange(caret, caret);
}
