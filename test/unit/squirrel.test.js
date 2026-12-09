const test = require('node:test');
const assert = require('node:assert/strict');
const { isSquirrelEvent } = require('../../src/main/squirrel');

test('the installer\'s events make the app quit, on Windows only', () => {
  for (const flag of ['--squirrel-install', '--squirrel-updated', '--squirrel-obsolete', '--squirrel-uninstall']) {
    assert.equal(isSquirrelEvent(['Mirastella.exe', flag, '0.1.0'], 'win32'), true, flag);
    assert.equal(isSquirrelEvent(['Mirastella', flag], 'darwin'), false);
  }
  assert.equal(isSquirrelEvent(['Mirastella.exe', '--squirrel-firstrun'], 'win32'), false);
  assert.equal(isSquirrelEvent(['Mirastella.exe'], 'win32'), false);
  assert.equal(isSquirrelEvent([], 'win32'), false);
});
