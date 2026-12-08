// The undo toast, at the foot of the sidebar and within its width: the Miro page beside it is a
// separate layer that would cover anything beyond. Main decides when it shows and for how long
// (six seconds); this draws what it pushes. Loaded by a <script> before app.js.
// The text may hold a name from the web: textContent only.
function createToast(host, { undoLabel, onUndo }) {
  const element = document.createElement('div');
  element.id = 'toast';
  element.className = 'toast';
  element.setAttribute('role', 'status');
  element.hidden = true;
  const text = document.createElement('span');
  text.className = 'toast-text';
  const button = document.createElement('button');
  button.id = 'toast-undo';
  button.type = 'button';
  button.className = 'toast-undo';
  button.addEventListener('click', onUndo);
  element.append(text, button);
  host.append(element);

  // `toast` is `{text, undo}` or null.
  function show(toast) {
    element.hidden = !toast;
    text.textContent = toast?.text ?? '';
    text.title = text.textContent; // it may be cut off
    button.textContent = undoLabel();
    button.hidden = !toast?.undo;
  }

  return { show, element };
}
