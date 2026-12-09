const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createPromptFlow } = require('../../src/core/prompt-flow');

test('fills a saved password once, then reports rejection', () => {
  const f = createPromptFlow();
  assert.deepEqual(f.promptShown('a', 'pw'), { type: 'fill', password: 'pw' });
  assert.deepEqual(f.promptShown('a', 'pw'), { type: 'rejected' });
  assert.equal(f.promptShown('a', 'pw'), null);
});

test('offers to save only after the board opens', () => {
  const f = createPromptFlow();
  f.promptShown('a', null);
  f.typed('a', 'p');
  f.typed('a', 'pw');
  assert.deepEqual(f.boardReady('a'), { type: 'offerSave', boardId: 'a', password: 'pw' });
  assert.equal(f.boardReady('a'), null);
});

test('switching boards drops the pending password', () => {
  const f = createPromptFlow();
  f.promptShown('a', null);
  f.typed('a', 'pw');
  f.navigated('b');
  assert.equal(f.boardReady('b'), null);
  assert.equal(f.boardReady('a'), null);
});

test('navigating to the same board keeps the pending password', () => {
  const f = createPromptFlow();
  f.promptShown('a', null);
  f.typed('a', 'pw');
  f.navigated('a');
  assert.deepEqual(f.boardReady('a'), { type: 'offerSave', boardId: 'a', password: 'pw' });
});

test('leaving for a page that is no board drops the pending password', () => {
  const f = createPromptFlow();
  f.promptShown('a', null);
  f.typed('a', 'pw');
  f.navigated(null);
  assert.equal(f.boardReady('a'), null);
});

test('no offer when the typed password equals the saved one', () => {
  const f = createPromptFlow();
  f.promptShown('a', 'pw');
  f.typed('a', 'pw');
  assert.equal(f.boardReady('a'), null);
});

test('after rejection a new password is offered as replacement', () => {
  const f = createPromptFlow();
  f.promptShown('a', 'pw');
  f.promptShown('a', 'pw');
  f.typed('a', 'new');
  assert.deepEqual(f.boardReady('a'), { type: 'offerSave', boardId: 'a', password: 'new' });
});

test('with nothing saved, repeated prompts yield nothing', () => {
  const f = createPromptFlow();
  assert.equal(f.promptShown('a', null), null);
  f.typed('a', 'wrong');
  assert.equal(f.promptShown('a', null), null);
  assert.equal(f.promptShown('a', null), null);
  f.typed('a', 'right');
  assert.deepEqual(f.boardReady('a'), { type: 'offerSave', boardId: 'a', password: 'right' });
});

test('a board that opened is filled again on a later visit', () => {
  const f = createPromptFlow();
  assert.deepEqual(f.promptShown('a', 'pw'), { type: 'fill', password: 'pw' });
  assert.equal(f.boardReady('a'), null);
  assert.deepEqual(f.promptShown('a', 'pw'), { type: 'fill', password: 'pw' });
});

test('typing without a prompt, or typing nothing, offers nothing', () => {
  const f = createPromptFlow();
  assert.equal(f.typed('a', 'pw'), null);
  assert.equal(f.boardReady('a'), null);
  f.promptShown('a', null);
  f.typed('a', 'pw');
  f.typed('a', '');
  assert.equal(f.boardReady('a'), null);
});

test('a ready board without a prompt yields nothing', () => {
  const f = createPromptFlow();
  assert.equal(f.boardReady('a'), null);
  assert.equal(f.navigated('a'), null);
});

test('a password typed for one board is never offered for another', () => {
  const f = createPromptFlow();
  f.promptShown('a', null);
  f.typed('a', 'pw');
  assert.equal(f.boardReady('b'), null);
  f.typed('b', 'other');
  assert.equal(f.boardReady('b'), null);
  assert.deepEqual(f.boardReady('a'), { type: 'offerSave', boardId: 'a', password: 'pw' });
});

test('a password submitted from the card is filled, and a following prompt is its rejection', () => {
  const f = createPromptFlow();
  assert.equal(f.promptShown('a', null), null);
  assert.deepEqual(f.submitted('a', 'guess'), { type: 'fill', password: 'guess' });
  assert.deepEqual(f.promptShown('a', null), { type: 'rejected' });
  assert.equal(f.promptShown('a', null), null);
  // Each new submit is checked again.
  assert.deepEqual(f.submitted('a', 'again'), { type: 'fill', password: 'again' });
  assert.deepEqual(f.promptShown('a', null), { type: 'rejected' });
});

test('a password submitted from the card is offered once the board opens, unless it is the saved one', () => {
  const f = createPromptFlow();
  f.promptShown('a', null);
  f.submitted('a', 'pw');
  assert.deepEqual(f.boardReady('a'), { type: 'offerSave', boardId: 'a', password: 'pw' });

  const g = createPromptFlow();
  g.promptShown('a', 'pw');
  g.promptShown('a', 'pw'); // the saved one was rejected
  g.submitted('a', 'pw');
  assert.equal(g.boardReady('a'), null);
  g.promptShown('a', 'pw');
  g.promptShown('a', 'pw');
  g.submitted('a', 'new');
  assert.deepEqual(g.boardReady('a'), { type: 'offerSave', boardId: 'a', password: 'new' });
});

test('a board switch drops a password submitted from the card', () => {
  const f = createPromptFlow();
  f.promptShown('a', null);
  f.submitted('a', 'pw');
  f.navigated('b');
  assert.equal(f.boardReady('a'), null);
  assert.equal(f.promptShown('a', null), null); // a new prompt, not a rejection
});

test('a password submitted before any prompt still counts as filled', () => {
  const f = createPromptFlow();
  assert.deepEqual(f.submitted('a', 'pw'), { type: 'fill', password: 'pw' });
  assert.deepEqual(f.promptShown('a', null), { type: 'rejected' });
});
