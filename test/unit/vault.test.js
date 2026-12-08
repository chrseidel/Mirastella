const test = require('node:test');
const assert = require('node:assert/strict');
const { createVault } = require('../../src/core/vault');

const fake = {
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (t) => Buffer.from('enc:' + t),
  decryptStringAsync: async (b) => ({ result: b.toString().slice(4), shouldReEncrypt: false }),
};
const fail = async () => { throw new Error('keychain'); };

test('vault saves nothing without encryption', async () => {
  const v = createVault({ isAsyncEncryptionAvailable: async () => false });
  assert.equal(await v.seal('pw'), null);
  assert.equal(await v.open('ZW5jOnB3'), null);
});

test('vault round trip', async () => {
  const v = createVault(fake);
  const sealed = await v.seal('pw');
  assert.equal(sealed, Buffer.from('enc:pw').toString('base64'));
  assert.equal(await v.open(sealed), 'pw');
});

test('vault gives null when encryption or decryption fails', async () => {
  assert.equal(await createVault({ ...fake, encryptStringAsync: fail }).seal('pw'), null);
  assert.equal(await createVault({ ...fake, decryptStringAsync: fail }).open('ZW5jOnB3'), null);
  assert.equal(await createVault({ isAsyncEncryptionAvailable: fail }).seal('pw'), null);
});

test('vault opens nothing when nothing is stored', async () => {
  assert.equal(await createVault(fake).open(null), null);
});
