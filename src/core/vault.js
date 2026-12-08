// Encryption through Electron's safeStorage, which is passed in.
// `null` means there is nothing to store or show; there is no plain-text fallback.
// Errors are dropped so that no secret can travel in a message.
function createVault(safeStorage) {
  async function attempt(work) {
    try {
      return (await safeStorage.isAsyncEncryptionAvailable()) ? await work() : null;
    } catch {
      return null;
    }
  }

  return {
    seal: (text) => attempt(async () => (await safeStorage.encryptStringAsync(text)).toString('base64')),
    open: (sealed) => attempt(async () => (await safeStorage.decryptStringAsync(Buffer.from(sealed, 'base64'))).result),
  };
}

module.exports = { createVault };
