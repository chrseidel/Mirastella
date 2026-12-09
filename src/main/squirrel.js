// The Windows installer (Squirrel) starts the app with --squirrel-install, --squirrel-updated,
// --squirrel-obsolete and --squirrel-uninstall while it sets up or removes it. The app must quit at
// once then; it does nothing else. (--squirrel-firstrun is a normal start.)
const isSquirrelEvent = (argv, platform = process.platform) => platform === 'win32'
  && /^--squirrel-(install|updated|obsolete|uninstall)$/.test(argv[1] ?? '');

module.exports = { isSquirrelEvent };
