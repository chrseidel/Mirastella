const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHistory } = require('../../src/core/history');

// `null` is a page that is no board, such as Miro home.
function visited(...ids) {
  const history = createHistory();
  for (const id of ids) history.visit(id);
  return history;
}

// Every board that Back leads to, in order.
function trail(history) {
  const ids = [];
  while (history.canBack()) ids.push(history.back());
  return ids;
}

test('a new history leads nowhere', () => {
  const history = createHistory();
  assert.equal(history.canBack(), false);
  assert.equal(history.canForward(), false);
  assert.equal(history.back(), null);
  assert.equal(history.forward(), null);
});

test('back and forward step through the boards in viewing order', () => {
  const history = visited('a', 'b', 'c');
  assert.equal(history.canForward(), false);
  assert.equal(history.back(), 'b');
  assert.equal(history.back(), 'a');
  assert.equal(history.canBack(), false);
  assert.equal(history.back(), null);
  assert.equal(history.forward(), 'b');
  assert.equal(history.forward(), 'c');
  assert.equal(history.forward(), null);
});

test('visiting the current board again adds nothing', () => {
  const history = visited('a', 'b', 'b');
  assert.equal(history.back(), 'a');
  history.visit('a');
  assert.equal(history.forward(), 'b', 'the forward entry stays');
});

test('visiting after going back drops the forward entries', () => {
  const history = visited('a', 'b', 'c');
  history.back();
  history.back();
  history.visit('d');
  assert.equal(history.canForward(), false);
  assert.deepEqual(trail(history), ['a']);
});

test('going back or forward does not itself add an entry, even when the board is then shown', () => {
  const history = visited('a', 'b', 'c');
  history.visit(history.back());
  history.visit(history.back());
  history.visit(history.forward());
  history.visit(history.forward());
  assert.deepEqual(trail(history), ['b', 'a']);
});

test('Miro home is no entry; from there, back returns to the board last viewed', () => {
  const history = visited(null);
  assert.equal(history.canBack(), false);
  history.visit('a');
  assert.equal(history.canBack(), false);
  history.visit(null);
  assert.equal(history.canBack(), true);
  assert.equal(history.back(), 'a');
  assert.equal(history.canBack(), false);

  history.visit('b');
  history.visit(null);
  history.visit('b');
  assert.deepEqual(trail(history), ['a']);
});

test('a removed board disappears from history', () => {
  const history = visited('a', 'b', 'c');
  history.remove('b');
  assert.deepEqual(trail(history), ['a']);
  assert.equal(history.forward(), 'c');
});

test('removing a board leaves no two equal neighbours', () => {
  const history = visited('a', 'b', 'a', 'c');
  history.remove('b');
  assert.deepEqual(trail(history), ['a']);
  assert.equal(history.forward(), 'c');
  assert.equal(history.forward(), null);

  const current = visited('a', 'b', 'a');
  current.remove('b');
  assert.equal(current.canBack(), false);
  assert.equal(current.canForward(), false);
});

test('removing a board keeps the place in history', () => {
  const history = visited('a', 'b', 'c', 'd');
  history.back();
  history.back(); // on b
  history.remove('a');
  history.remove('d');
  assert.equal(history.canBack(), false);
  assert.equal(history.forward(), 'c');
});

test('after removing the current board, back returns to the one before it', () => {
  const history = visited('a', 'b', 'c');
  history.remove('c');
  history.visit(null); // the app shows Miro home in its place
  assert.equal(history.back(), 'b');
  assert.equal(history.back(), 'a');

  const middle = visited('a', 'b', 'c');
  middle.back();
  middle.remove('b');
  assert.equal(middle.back(), 'a');
  assert.equal(middle.forward(), 'c');

  const first = visited('a', 'b');
  first.back();
  first.remove('a');
  assert.equal(first.canBack(), false);
  assert.equal(first.forward(), 'b');

  const only = visited('a');
  only.remove('a');
  assert.equal(only.canBack(), false);
  assert.equal(only.canForward(), false);
});
