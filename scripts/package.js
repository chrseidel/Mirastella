// Packages the app into dist/Mirastella-<platform>-<arch>/.
// PLATFORM (darwin or win32) and ARCH (arm64 or x64) default to this machine's platform, and to
// arm64 on a Mac and x64 on Windows.
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { packager } = require('@electron/packager');

const platform = process.env.PLATFORM ?? process.platform;
const arch = process.env.ARCH ?? (platform === 'win32' ? 'x64' : 'arm64');
const root = path.join(__dirname, '..');

// Renaming the app and changing its icon breaks the signature Electron ships with, and macOS calls
// an app with a broken signature "damaged" once it was downloaded. Signing the whole bundle again
// with an ad-hoc identity makes it valid, so that the first start shows the usual "unidentified
// developer" prompt instead. The check fails the build if the seal still does not hold.
function sealMacApp(dir) {
  const app = path.join(dir, 'Mirastella.app');
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
}

packager({
  dir: root,
  name: 'Mirastella',
  platform,
  arch,
  out: path.join(root, 'dist'),
  overwrite: true,
  icon: path.join(root, 'build', platform === 'win32' ? 'Mirastella.ico' : 'Mirastella.icns'),
  // The bundle holds only src/ and package.json.
  ignore: [/^\/(?!(src|package\.json)($|\/))/, /\.log$/],
}).then((paths) => {
  if (platform === 'darwin') paths.forEach(sealMacApp);
  console.log(`Wrote ${paths.join(', ')}`);
}, (error) => {
  console.error(error);
  process.exit(1);
});
