// `npm run e2e`: runs every *.e2e.js beside this file inside Electron, without a network.
// Each file exports `tests`, an array of [name, async function], run in order.
// E2E_ONLY=look,layout runs only the files whose names start with one of these words.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');

const TIMEOUT_MS = 180_000; // the suite takes about 80 s
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'boardkeeper-e2e-'));

function finish(code) {
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
}

// Electron would otherwise show a dialog for an uncaught error and wait for a click.
function crash(error) {
  console.error(error);
  finish(1);
}
process.on('uncaughtException', crash);
process.on('unhandledRejection', crash);
setTimeout(() => crash(new Error(`e2e timed out after ${TIMEOUT_MS} ms`)), TIMEOUT_MS);

app.setPath('userData', path.join(temp, 'electron'));
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND'); // backstop: nothing leaves the machine
app.commandLine.appendSwitch('use-mock-keychain');
app.dock?.hide();
app.on('window-all-closed', () => {}); // tests close and reopen the app

async function run() {
  await app.whenReady();
  let failures = 0;
  let count = 0;
  const only = process.env.E2E_ONLY?.split(',') ?? null;
  const chosen = (name) => !only || only.some((word) => name.startsWith(word));
  for (const file of fs.readdirSync(__dirname).filter((name) => name.endsWith('.e2e.js') && chosen(name)).sort()) {
    for (const [name, test] of require(path.join(__dirname, file)).tests(temp)) {
      count += 1;
      try {
        await test();
        console.log(`ok   ${file}: ${name}`);
      } catch (error) {
        failures += 1;
        console.log(`FAIL ${file}: ${name}\n${error.stack}`);
      }
    }
  }
  console.log(`${count - failures}/${count} passed`);
  finish(failures === 0 && count > 0 ? 0 : 1);
}

run().catch(crash);
