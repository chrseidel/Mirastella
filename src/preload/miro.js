// Watches a Miro board's password prompt and fills it when the main process says so.
// Only in the top frame of https://miro.com. The page gets nothing: no contextBridge, no globals.
// Nothing here logs; a failure only means the user types the password.
const { ipcRenderer } = require('electron');

const testid = (name) => `[data-testid="${name}"]`;
const INPUT_SELECTOR = testid('rtb-password-access-input__input');
const SUBMIT_SELECTOR = testid('rtb-password-access-input__set-btn'); // a div, not a button
const STATUS_SELECTOR = testid('rtb-password-access-input__status'); // a wrong password; the prompt stays
const READY_SELECTOR = `${testid('canvas-controls-wrapper')}, ${testid('board-title')}`; // absent on the prompt

function watch() {
  const report = (kind, value) => ipcRenderer.send('miro:prompt', kind, value);
  const present = { input: false, status: false, ready: false };

  // Reports what has appeared since the last look.
  function look() {
    const input = Boolean(document.querySelector(INPUT_SELECTOR));
    const status = input && Boolean(document.querySelector(STATUS_SELECTOR));
    const ready = Boolean(document.querySelector(READY_SELECTOR));
    if (input && !present.input) report('shown');
    if (status && !present.status) report('shown'); // counts as a second prompt
    if (ready && !present.ready) report('ready');
    Object.assign(present, { input, status, ready });
  }

  new MutationObserver(() => {
    try {
      look();
    } catch {
      // The page is left alone.
    }
  }).observe(document, { childList: true, subtree: true });

  // Only the person's own typing counts, not our fill.
  document.addEventListener('input', (event) => {
    if (event.isTrusted && event.target instanceof HTMLInputElement && event.target.matches(INPUT_SELECTOR)) {
      report('typed', event.target.value);
    }
  }, true);

  // React keeps its own copy of the value: the native setter and an input event make it see the change.
  ipcRenderer.on('miro:fill', (_event, password) => {
    try {
      const input = document.querySelector(INPUT_SELECTOR);
      if (!input || typeof password !== 'string') return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, password);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      setTimeout(() => document.querySelector(SUBMIT_SELECTOR)?.click(), 0);
    } catch {
      // The user types it.
    }
  });

  look();
}

try {
  if (window === window.top && window.location.origin === 'https://miro.com') watch();
} catch {
  // A preload that fails must not stop the board from opening.
}
