const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createViewPool } = require('../../src/main/view-pool');

const HOME = Symbol('home');

// A pool of plain objects that logs what it was asked to do.
function pool(max = 3, counts = () => true) {
  const log = [];
  let made = 0;
  const views = createViewPool({
    max,
    counts,
    create: (key) => {
      made += 1;
      const view = { name: `${String(key.description ?? key)}#${made}` };
      log.push(`create ${view.name}`);
      return view;
    },
    destroy: (view) => log.push(`destroy ${view.name}`),
    show: (view, previous) => log.push(`show ${view.name}${previous ? ` hide ${previous.name}` : ''}`),
  });
  return { views, log };
}

test('showing a key creates its view and shows it', () => {
  const { views, log } = pool();
  const { view, created } = views.show('a');
  assert.equal(created, true);
  assert.equal(views.shown, view);
  assert.equal(views.get('a'), view);
  assert.equal(views.keyOf(view), 'a');
  assert.deepEqual(log, ['create a#1', 'show a#1']);
});

test('showing a loaded key creates nothing', () => {
  const { views, log } = pool();
  const a = views.show('a').view;
  views.show('b');
  log.length = 0;
  const again = views.show('a');
  assert.equal(again.created, false);
  assert.equal(again.view, a);
  assert.deepEqual(log, ['show a#1 hide b#2']);
});

test('showing the shown key does nothing', () => {
  const { views, log } = pool();
  views.show('a');
  log.length = 0;
  assert.equal(views.show('a').created, false);
  assert.deepEqual(log, []);
});

test('the least recently shown view is destroyed first', () => {
  const { views, log } = pool(3);
  views.show(HOME);
  views.show('a');
  views.show('b');
  views.show(HOME); // now a is the oldest
  log.length = 0;
  views.show('c');
  assert.deepEqual(log, ['create c#4', 'show c#4 hide home#1', 'destroy a#2']);
  assert.equal(views.get('a'), undefined);
  assert.deepEqual(views.keys(), ['c', HOME, 'b'], 'most recently shown first');
});

test('a key that does not count stays and leaves its place to another', () => {
  const { views, log } = pool(2, (key) => key !== HOME);
  views.show(HOME);
  views.show('a');
  views.show('b');
  assert.deepEqual(views.keys(), ['b', 'a', HOME]);
  log.length = 0;
  views.show('c');
  assert.deepEqual(log, ['create c#4', 'show c#4 hide b#3', 'destroy a#2']);
  assert.deepEqual(views.keys(), ['c', 'b', HOME]);
  views.show(HOME);
  views.show('d');
  assert.deepEqual(views.keys(), ['d', HOME, 'c']);
});

test('the shown view moving from an uncounted key to a counted one pushes out the oldest', () => {
  const { views, log } = pool(2, (key) => key !== HOME);
  views.show('a');
  views.show('b');
  const home = views.show(HOME).view;
  log.length = 0;
  assert.equal(views.rekey(home, 'c'), true);
  assert.deepEqual(log, ['destroy a#1']);
  assert.deepEqual(views.keys(), ['c', 'b']);
});

test('a hidden view moving so goes itself when it is the oldest', () => {
  const { views, log } = pool(2, (key) => key !== HOME);
  const home = views.show(HOME).view;
  views.show('a');
  views.show('b');
  log.length = 0;
  assert.equal(views.rekey(home, 'c'), false);
  assert.deepEqual(log, ['destroy home#1']);
  assert.equal(views.keyOf(home), undefined);
  assert.deepEqual(views.keys(), ['b', 'a']);
});

test('the shown view is never destroyed, even when the pool holds one view', () => {
  const { views, log } = pool(1);
  views.show('a');
  views.show('b');
  assert.deepEqual(log, ['create a#1', 'show a#1', 'create b#2', 'show b#2 hide a#1', 'destroy a#1']);
  assert.equal(views.shown.name, 'b#2');
});

test('a view whose page moves to another board is re-keyed in place', () => {
  const { views, log } = pool();
  const a = views.show('a').view;
  views.show('b');
  log.length = 0;
  assert.equal(views.rekey(a, 'z'), true);
  assert.equal(views.keyOf(a), 'z');
  assert.equal(views.get('a'), undefined);
  assert.equal(views.get('z'), a);
  assert.deepEqual(views.keys(), ['b', 'z'], 'a hidden view keeps its age');
  assert.deepEqual(log, []);
});

test('an older view already holding that board is destroyed', () => {
  const { views, log } = pool();
  const old = views.show('a').view;
  const moving = views.show('b').view;
  log.length = 0;
  assert.equal(views.rekey(moving, 'a'), true);
  assert.deepEqual(log, ['destroy a#1']);
  assert.equal(views.get('a'), moving);
  assert.equal(views.keyOf(old), undefined);
  assert.deepEqual(views.keys(), ['a']);
});

test('a hidden view moving to the shown board is destroyed instead', () => {
  const { views, log } = pool();
  const hidden = views.show('a').view;
  const shown = views.show('b').view;
  log.length = 0;
  assert.equal(views.rekey(hidden, 'b'), false);
  assert.deepEqual(log, ['destroy a#1']);
  assert.equal(views.get('b'), shown);
  assert.equal(views.keyOf(hidden), undefined);
});

test('re-keying to the same key or an unknown view changes nothing', () => {
  const { views, log } = pool();
  const a = views.show('a').view;
  log.length = 0;
  assert.equal(views.rekey(a, 'a'), true);
  assert.equal(views.rekey({ name: 'stranger' }, 'a'), false);
  assert.deepEqual(log, []);
  assert.equal(views.get('a'), a);
});

test('a discarded hidden view is destroyed at once', () => {
  const { views, log } = pool();
  const a = views.show('a').view;
  views.show('b');
  log.length = 0;
  views.discard(a);
  assert.deepEqual(log, ['destroy a#1']);
  assert.equal(views.get('a'), undefined);
  views.discard(a); // twice is harmless
  assert.deepEqual(log, ['destroy a#1']);
});

test('a discarded shown view stays on screen until something else is shown, and is then reloaded', () => {
  const { views, log } = pool();
  const a = views.show('a').view;
  log.length = 0;
  views.discard(a);
  assert.deepEqual(log, []);
  assert.equal(views.shown, a);
  assert.equal(views.get('a'), undefined);
  assert.equal(views.keyOf(a), undefined);
  assert.deepEqual(views.all(), [a]);
  const again = views.show('a');
  assert.equal(again.created, true);
  assert.deepEqual(log, ['create a#2', 'show a#2 hide a#1', 'destroy a#1']);
});

test('clear destroys every view, the shown one too', () => {
  const { views, log } = pool();
  views.show('a');
  views.show('b');
  log.length = 0;
  views.clear();
  assert.deepEqual(log.sort(), ['destroy a#1', 'destroy b#2']);
  assert.equal(views.shown, null);
  assert.deepEqual(views.all(), []);
});
