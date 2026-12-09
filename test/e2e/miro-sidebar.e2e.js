const assert = require('node:assert/strict');
const path = require('node:path');
const { startApp, waitFor, inPage, close } = require('./helpers');

const CLOSE = '[data-testid="icon-button-close-sidebar"]';

exports.tests = (temp) => {
  let keeper;
  const page = (code) => inPage(keeper.view.webContents, code);
  const sidebarShown = () => page(`Boolean(document.querySelector('${CLOSE}'))`);

  return [
    ['Miro\'s own sidebar is closed once when a board opens, even if it appears late', async () => {
      keeper = await startApp(path.join(temp, 'miro-sidebar'));
      await keeper.openLink('https://miro.com/app/board/sidebar1=/');
      await waitFor(async () => await page('window.timesClosed') === 1, 'the sidebar to be closed');
      assert.equal(await sidebarShown(), false);
    }],

    ['a sidebar the user opens again stays open', async () => {
      await page('window.showSidebar(); null');
      await new Promise((resolve) => setTimeout(resolve, 500));
      assert.equal(await sidebarShown(), true);
      assert.equal(await page('window.timesClosed'), 1);
    }],

    ['the next board gets the same treatment', async () => {
      await keeper.openLink('https://miro.com/app/board/sidebar2=/');
      await waitFor(async () => await page('window.timesClosed') === 1, 'the second board\'s sidebar to be closed');
      assert.equal(await sidebarShown(), false);
      await close(keeper);
    }],
  ];
};
