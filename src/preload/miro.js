// Watches a Miro board's password prompt and fills it when the main process says so. It also closes
// Miro's own sidebar when a board opens.
// Only in the top frame of https://miro.com. The page gets nothing: no contextBridge, no globals.
// Nothing here logs; a failure only means the user types the password.
const { ipcRenderer } = require('electron');

const testid = (name) => `[data-testid="${name}"]`;
const INPUT_SELECTOR = testid('rtb-password-access-input__input');
const SUBMIT_SELECTOR = testid('rtb-password-access-input__set-btn'); // a div, not a button
const STATUS_SELECTOR = testid('rtb-password-access-input__status'); // a wrong password; the prompt stays
const SPINNER_SELECTOR = testid('rtb-password-access-input__spinner'); // checking, in place of the submit control
const READY_SELECTOR = `${testid('canvas-controls-wrapper')}, ${testid('board-title')}`; // absent on the prompt

const CLOSE_SIDEBAR_SELECTOR = testid('icon-button-close-sidebar'); // Miro's own sidebar: Mirastella has its own
const SIDEBAR_GRACE_MS = 10000; // how long after a board opens its sidebar may still appear and be closed

// The board id of a path, decoded as the main process does, or null. Another address of the same
// board (with or without the closing slash, say) is the same prompt.
function boardOf(pathname) {
  const match = /^\/app\/board\/([^/]+)\/?$/.exec(pathname);
  try {
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

function watch() {
  const report = (kind, value) => ipcRenderer.send('miro:prompt', kind, value);
  const find = (selector) => document.querySelector(selector);
  let board = boardOf(window.location.pathname); // Miro may move to another board without a new page
  let prompted = false; // a prompt was reported, and the board has not opened since
  let check = null; // after a submit until its result is known: { spinner: seen yet }
  let open = false;
  // Miro's sidebar is closed once per opened board, as it appears; one the user opens again stays.
  let sidebar = { done: false, since: Date.now() };
  let filling = false; // our own submit of a saved password, which is no one's typing

  // Reports what has changed since the last look. A re-created input is the same prompt, and a
  // status counts as a rejection only once a submitted password has been checked.
  function look() {
    const now = boardOf(window.location.pathname);
    if (now !== board) {
      board = now;
      prompted = false;
      check = null;
      sidebar = { done: false, since: Date.now() };
    }
    const input = Boolean(find(INPUT_SELECTOR));
    const spinner = Boolean(find(SPINNER_SELECTOR));
    if (input && !prompted) {
      prompted = true;
      report('shown');
    }
    if (check && spinner) check.spinner = true;
    if (check?.spinner && !spinner && input) {
      if (find(STATUS_SELECTOR)) report('shown'); // a wrong password counts as a second prompt
      check = null;
    }
    // The prompt must be gone: Miro may draw parts of the board behind it.
    const opened = Boolean(find(READY_SELECTOR)) && !input && !spinner;
    if (opened && !open) {
      prompted = false;
      check = null;
      sidebar = { done: false, since: Date.now() };
      report('ready');
    }
    open = opened;
    if (opened && !sidebar.done && Date.now() - sidebar.since < SIDEBAR_GRACE_MS) {
      const close = find(CLOSE_SIDEBAR_SELECTOR);
      if (close) {
        sidebar.done = true;
        close.click();
      }
    }
  }

  new MutationObserver(() => {
    try {
      look();
    } catch {
      // The page is left alone.
    }
  }).observe(document, { childList: true, subtree: true });

  // A submit starts a check. What was submitted is reported as it stands now, so that an edit
  // while checking changes nothing.
  // While the spinner shows, a check is already running and Miro takes no new submit.
  function submitted() {
    const input = find(INPUT_SELECTOR);
    if (!input || find(SPINNER_SELECTOR)) return;
    check = { spinner: false };
    if (!filling) report('typed', input.value);
  }
  document.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest(SUBMIT_SELECTOR)) submitted();
  }, true);
  document.addEventListener('keydown', (event) => {
    const { target } = event;
    if (event.key === 'Enter' && target instanceof HTMLInputElement && target.matches(INPUT_SELECTOR)) submitted();
  }, true);

  // React keeps its own copy of the value: the native setter and an input event make it see the change.
  // `boardId` is the board the password is for: on any other the page gets nothing, and a page that
  // has moved on before the submit gets its field emptied again.
  const setValue = (input, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  ipcRenderer.on('miro:fill', (_event, password, boardId) => {
    try {
      const input = document.querySelector(INPUT_SELECTOR);
      const here = () => typeof boardId === 'string' && boardOf(window.location.pathname) === boardId;
      // While Miro checks, it takes no new submit: the value would be left in the field unsent.
      if (!input || typeof password !== 'string' || !here() || find(SPINNER_SELECTOR)) return;
      setValue(input, password);
      setTimeout(() => {
        if (!here()) {
          if (input.isConnected) setValue(input, '');
          return;
        }
        filling = true;
        try {
          find(SUBMIT_SELECTOR)?.click();
        } finally {
          filling = false;
        }
      }, 0);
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
