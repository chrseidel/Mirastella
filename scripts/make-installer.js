// Windows only: wraps dist/Mirastella-win32-<arch>/ into dist/Mirastella-Setup.exe (Squirrel).
// Usage: node scripts/make-installer.js [output.exe]; ARCH defaults to x64.
const fs = require('node:fs');
const path = require('node:path');
const { createWindowsInstaller } = require('electron-winstaller');

const arch = process.env.ARCH ?? 'x64';
const root = path.join(__dirname, '..');
const output = path.resolve(process.argv[2] ?? path.join(root, 'dist', 'Mirastella-Setup.exe'));
const work = path.join(root, 'dist', 'installer');

fs.rmSync(work, { recursive: true, force: true });
createWindowsInstaller({
  appDirectory: path.join(root, 'dist', `Mirastella-win32-${arch}`),
  outputDirectory: work,
  name: 'Mirastella',
  title: 'Mirastella',
  exe: 'Mirastella.exe',
  authors: 'Mirastella',
  description: 'Miro boards in your own folder tree',
  setupIcon: path.join(root, 'build', 'Mirastella.ico'),
  setupExe: 'Mirastella-Setup.exe',
  noMsi: true,
}).then(() => {
  fs.copyFileSync(path.join(work, 'Mirastella-Setup.exe'), output);
  console.log(`Wrote ${output}`);
}, (error) => {
  console.error(error);
  process.exit(1);
});
