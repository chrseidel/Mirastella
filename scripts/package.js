// Packages the app into dist/Mirastella-<platform>-<arch>/.
// PLATFORM (darwin or win32) and ARCH (arm64 or x64) default to this machine's platform, and to
// arm64 on a Mac and x64 on Windows.
const path = require('node:path');
const { packager } = require('@electron/packager');

const platform = process.env.PLATFORM ?? process.platform;
const arch = process.env.ARCH ?? (platform === 'win32' ? 'x64' : 'arm64');
const root = path.join(__dirname, '..');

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
}).then((paths) => console.log(`Wrote ${paths.join(', ')}`), (error) => {
  console.error(error);
  process.exit(1);
});
