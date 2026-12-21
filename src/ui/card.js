// The card in the board area, where the Miro view is otherwise: main hides the view while it pushes a
// card. Loaded by a <script> before app.js. Titles come from the web: textContent only.
// A password is in the page only while typed, or after Reveal, and goes with the card.
//
// `card.show(pushed, view)` draws what main pushes: null, or `{type, boardId}` (`unlock` also has a
// `status`); `view` is
// `{t, board, toast}`. A card is built once for its type and board and then only updated, so that a
// state push never touches what is typed in it. Each type has a builder in `types`, which fills the
// shell and returns `update(pushed, view)`.
// `remember()` notes where the focus is and returns a function that finds that element again;
// `fallback()` is where the focus goes when it is gone.
function createCard(host, { keeper, remember, fallback }) {
  let current = null; // { key, boardId, element, opener, update }: a new object for each card shown

  function make(tag, properties = {}, children = []) {
    const element = Object.assign(document.createElement(tag), properties);
    element.append(...children);
    return element;
  }
  const button = (id, className = 'button', type = 'button') => make('button', { id, type, className });

  // Reveal, copy, change and delete the saved password of one board.
  function edit(shell, boardId) {
    // A late answer must not reach a card that has been closed or replaced.
    const session = current;
    const live = () => current === session;
    let view = null;
    let statusKey = null; // kept as a key, to follow the language
    let revealed = null; // what Reveal put into the field

    const input = make('input', { id: 'password', type: 'password', autocomplete: 'off', spellcheck: false });
    const label = make('label', { htmlFor: 'password' });
    const save = button('save-password', 'button primary', 'submit');
    const reveal = button('reveal-password');
    const copy = button('copy-password');
    const remove = button('delete-password', 'button danger');
    const status = make('p', { id: 'password-status' });
    status.setAttribute('role', 'status');
    const form = make('form', {}, [label, input, save]);
    shell.body.append(form, make('div', { className: 'card-actions' }, [reveal, copy, remove]), status);

    function say(key) {
      statusKey = key;
      status.textContent = key ? view.t(key) : '';
    }

    // Takes a revealed password out of the field again, unless it has been changed since.
    function hide() {
      if (revealed !== null && input.value === revealed) input.value = '';
      revealed = null;
      input.type = 'password';
    }

    const ready = () => { save.disabled = input.value === ''; };

    input.addEventListener('input', () => {
      say(null);
      ready();
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!live() || input.value === '') return;
      const saved = await keeper.setPassword(boardId, input.value);
      if (!live()) return;
      if (saved) keeper.closeCard(boardId);
      else say(view.board.hasPassword ? 'status.notSavedKept' : 'status.notSaved');
    });
    reveal.addEventListener('click', async () => {
      const before = input.value;
      const password = await keeper.revealPassword(boardId);
      // Dropped too if the password has been deleted meanwhile.
      if (!live() || input.value !== before || !view.board.hasPassword) return;
      if (password === null) return say('status.notShown');
      input.type = 'text';
      input.value = revealed = password;
      say(null);
      ready();
    });
    copy.addEventListener('click', async () => {
      const copied = await keeper.copyPassword(boardId);
      if (live()) say(copied ? 'status.passwordCopied' : 'status.passwordNotCopied');
    });
    remove.addEventListener('click', async () => {
      const deleted = await keeper.setPassword(boardId, null);
      if (!live() || !deleted) return;
      hide();
      say(null);
      ready();
      input.focus(); // the button is disabled now
    });

    return (_pushed, next) => {
      view = next;
      const { t, board } = view;
      const { hasPassword } = board;
      shell.title.textContent = t('password.title', { title: boardTitle(t, board) });
      shell.text.textContent = t(hasPassword ? 'password.hint.saved' : 'password.hint.none');
      label.textContent = t('password.label');
      input.placeholder = t(hasPassword ? 'password.saved' : 'password.none');
      save.textContent = t('button.save');
      reveal.textContent = t('button.reveal');
      copy.textContent = t('button.copy');
      remove.textContent = t('button.delete');
      for (const other of [reveal, copy, remove]) other.disabled = !hasPassword;
      ready();
      say(statusKey);
    };
  }

  // A board that asks for a password that is not saved: what is typed goes to main, which hands it to
  // that board's page alone. Main says how the check goes; Miro's own prompt is a click away.
  function unlock(shell, boardId) {
    const session = current;
    const live = () => current === session;
    let view = null;
    let status = null;
    let wrong = false; // until the next key: Miro refused what was typed

    const input = make('input', { id: 'unlock-password', type: 'password', autocomplete: 'off', spellcheck: false });
    const label = make('label', { htmlFor: 'unlock-password' });
    const save = make('input', { id: 'unlock-save', type: 'checkbox', checked: true });
    const saveLabel = make('label', { htmlFor: 'unlock-save' });
    const submit = button('unlock-submit', 'button primary', 'submit');
    const message = make('p', { id: 'unlock-status' });
    message.setAttribute('role', 'status');
    const miro = button('unlock-miro', 'link');
    const form = make('form', {}, [
      label, input, message, make('div', { className: 'card-check' }, [save, saveLabel]), submit,
    ]);
    shell.body.append(form, miro);
    shell.close.remove(); // the link is the way out

    const ready = () => { submit.disabled = input.value === '' || status === 'checking'; };
    function mark() {
      if (wrong) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
      message.textContent = wrong ? view.t('unlock.wrong') : '';
    }

    input.addEventListener('input', () => {
      wrong = false;
      mark();
      ready();
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!live() || input.value === '' || status === 'checking') return;
      keeper.unlock(boardId, input.value, save.checked);
    });
    miro.addEventListener('click', () => keeper.showMiroPrompt(boardId));

    return (pushed, next) => {
      view = next;
      const { t, board } = view;
      const before = status;
      status = pushed.status;
      shell.title.textContent = t('unlock.title', { title: boardTitle(t, board) });
      shell.text.textContent = t('unlock.hint');
      label.textContent = t('password.label');
      saveLabel.textContent = t('unlock.save');
      submit.textContent = t(status === 'checking' ? 'unlock.checking' : 'unlock.submit');
      miro.textContent = t('unlock.miro');
      input.readOnly = status === 'checking';
      submit.setAttribute('aria-busy', String(status === 'checking'));
      ready();
      if (status !== 'wrong') wrong = false;
      else if (before !== 'wrong') {
        wrong = true;
        // To try again, the next key replaces what was typed.
        input.focus();
        input.select();
      }
      mark();
    };
  }

  // A board that asks a guest for its password: signing in again may be all it takes.
  function signin(shell, boardId) {
    const submit = button('signin-submit', 'button primary');
    const password = button('signin-password', 'link');
    shell.body.append(submit, password);
    shell.close.remove(); // the link is the way out
    submit.addEventListener('click', () => keeper.signIn(boardId));
    password.addEventListener('click', () => keeper.skipSignIn(boardId));

    return (_pushed, { t, board }) => {
      shell.title.textContent = t('signin.title');
      shell.text.textContent = t('signin.hint', { title: boardTitle(t, board) });
      submit.textContent = t('signin.submit');
      password.textContent = t('signin.password');
    };
  }

  const types = { edit, unlock, signin };

  // The frame every card has: a lock, a way out, a title, a line of text, then the type's own part.
  function build(pushed, key) {
    const lock = make('span', { className: 'card-lock' }, [icon('lock')]);
    const closeButton = button('close-password');
    const title = make('h1', { id: 'card-title' });
    const text = make('p', { className: 'card-text' });
    const body = make('div', { className: 'card-body' });
    const element = make('section', { id: 'card', className: 'card' }, [
      make('div', { className: 'card-top' }, [lock, closeButton]), title, text, body,
    ]);
    element.setAttribute('aria-labelledby', 'card-title');
    element.dataset.type = pushed.type;
    closeButton.addEventListener('click', close);

    current = { key, boardId: pushed.boardId, element, opener: remember() };
    const update = types[pushed.type]({ title, text, body, close: closeButton }, pushed.boardId);
    let undo = null; // the deletion's toast, where the sidebar cannot show it

    current.update = (next, view) => {
      closeButton.textContent = view.t('button.close');
      update(next, view);
      if (!view.toast) {
        undo?.remove();
        undo = null;
        return;
      }
      if (!undo) {
        const action = make('button', { type: 'button', className: 'toast-undo' });
        action.addEventListener('click', () => keeper.undo());
        undo = make('div', { id: 'card-undo', className: 'card-undo' }, [make('span', { className: 'text' }), action]);
        undo.setAttribute('role', 'status');
        element.append(undo);
      }
      undo.firstChild.textContent = view.toast.text;
      undo.lastChild.textContent = view.t('toast.undo');
    };
    host.append(element);
  }

  function remove() {
    if (!current) return;
    const { element, opener } = current;
    const hadFocus = element.contains(document.activeElement);
    current = null;
    for (const input of element.querySelectorAll('input')) input.value = '';
    element.remove();
    if (!hadFocus) return;
    const back = opener();
    (back?.isConnected && back !== document.body && !back.disabled ? back : fallback()).focus();
  }

  function show(pushed, view) {
    const key = pushed && `${pushed.type}:${pushed.boardId}`;
    const fresh = current?.key !== key;
    if (fresh) {
      // A card that replaces another hands on what the focus goes back to.
      const opener = current?.element.contains(document.activeElement) ? current.opener : null;
      remove();
      if (!pushed) return;
      build(pushed, key);
      if (opener) current.opener = opener;
    }
    if (!pushed) return;
    current.update(pushed, view);
    if (fresh) focus();
  }

  const focus = () => current?.element.querySelector('input, #signin-submit')?.focus();

  // Esc and Close: main takes the card away and brings the view back.
  function close() {
    if (current) keeper.closeCard(current.boardId);
  }

  return { show, focus, close };
}
