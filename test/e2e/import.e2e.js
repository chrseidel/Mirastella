const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startApp, waitFor, close, xor } = require('./helpers');
const { children } = require('../../src/core/library');

const FIXTURE = path.join(__dirname, 'fixtures', 'official-settings.json');
const SHARED = 'https://miro.com/app/board/shared=/?share_link_id=424242';
const QUESTION = 'Import 3 boards from the Miro app?';
const unseal = (sealed) => xor(Buffer.from(sealed, 'base64')).toString();

exports.tests = (temp) => {
  const dir = (name) => path.join(temp, `import-${name}`);
  const library = (name) => path.join(dir(name), 'library.json');
  // A copy, so that a test can tell whether the app wrote to it.
  const official = path.join(temp, 'official-settings.json');
  const original = fs.readFileSync(FIXTURE, 'utf8');
  const asked = (keeper) => keeper.native.asked.map((question) => question.message);
  const folderNames = (state) => Object.values(state.folders).map((folder) => folder.name).sort();

  // Starts, waits for the import to be over, hands the app to `check` and closes it.
  async function run(name, options, check) {
    const keeper = await startApp(dir(name), { officialSettings: official, ...options });
    try {
      await keeper.imported;
      await check(keeper);
    } finally {
      await close(keeper);
    }
  }

  function seed(name, state) {
    fs.mkdirSync(dir(name), { recursive: true });
    const text = JSON.stringify(state);
    fs.writeFileSync(library(name), text);
    return text;
  }

  return [
    ['Yes imports into the folder "Imported" and seals the share link', async () => {
      fs.writeFileSync(official, original);
      fs.utimesSync(official, new Date(0), new Date(0));
      await run('yes', { answer: true }, (keeper) => {
        assert.deepEqual(asked(keeper), [QUESTION]);
        const { boards, folders, importOffered } = keeper.getState();
        assert.equal(importOffered, true);
        assert.deepEqual(Object.keys(boards).sort(), ['foreign=', 'plain=', 'shared=']);
        for (const board of Object.values(boards)) assert.equal(folders[board.folderId].name, 'Imported');
        assert.equal(boards['shared='].title, 'Invented retro');
        assert.equal(unseal(boards['shared='].link), SHARED);
        assert.equal(boards['plain='].link, null);
        assert.equal(boards['foreign='].link, null);
        assert.ok(!fs.readFileSync(library('yes'), 'utf8').includes('share_link_id'));
      });
      assert.equal(fs.readFileSync(official, 'utf8'), original);
      assert.equal(fs.statSync(official).mtimeMs, 0);
    }],

    ['importing twice adds nothing the second time', async () => {
      const before = JSON.parse(fs.readFileSync(library('yes'), 'utf8'));
      await run('yes', { answer: true }, (keeper) => {
        assert.deepEqual(asked(keeper), []);
        assert.deepEqual(keeper.getState().boards, before.boards);
      });
      // Even if it were offered again, there would be nothing new.
      seed('yes', { ...before, importOffered: false });
      await run('yes', { answer: true }, (keeper) => {
        assert.deepEqual(asked(keeper), []);
        assert.deepEqual(keeper.getState().boards, before.boards);
        assert.deepEqual(folderNames(keeper.getState()), ['Imported', 'Inbox']);
      });
    }],

    ['known boards are left alone and not counted', async () => {
      const mine = { id: 'shared=', title: 'Mine', folderId: 'inbox', favorite: true, link: null, secret: null };
      const seeded = seed('known', {
        version: 1,
        folders: { inbox: { id: 'inbox', name: 'Inbox', parentId: null } },
        boards: { 'shared=': mine },
      });
      await run('known', { answer: true }, (keeper) => {
        assert.deepEqual(asked(keeper), ['Import 2 boards from the Miro app?']);
        assert.deepEqual(keeper.getState().boards['shared='], { ...mine, order: 0, protected: false });
        assert.equal(Object.keys(keeper.getState().boards).length, 3);
        // The new folder comes before the Inbox.
        const { folders } = keeper.getState();
        assert.deepEqual(children(keeper.getState(), null).map(({ id }) => folders[id].name), ['Imported', 'Inbox']);
      });
      // The seeded file was one from before the redesign: its copy is still there, as it was.
      assert.equal(fs.readFileSync(`${library('known')}.before-redesign`, 'utf8'), seeded);
    }],

    ['a board that appears while the question is open is left alone', async () => {
      let answer;
      const keeper = await startApp(dir('late'), {
        officialSettings: official, answer: new Promise((resolve) => { answer = resolve; }),
      });
      try {
        await keeper.openLink('https://miro.com/app/board/plain=/');
        await waitFor(() => keeper.getState().boards['plain='], 'the tracked board');
        answer(true);
        await keeper.imported;
        assert.equal(keeper.getState().boards['plain='].folderId, 'inbox');
        assert.equal(Object.keys(keeper.getState().boards).length, 3);
      } finally {
        await close(keeper);
      }
    }],

    ['No imports nothing and is not asked again', async () => {
      await run('no', { answer: false }, (keeper) => {
        assert.deepEqual(asked(keeper), [QUESTION]);
        assert.deepEqual(keeper.getState().boards, {});
        assert.deepEqual(folderNames(keeper.getState()), ['Inbox']);
      });
      assert.equal(JSON.parse(fs.readFileSync(library('no'), 'utf8')).importOffered, true);
      await run('no', { answer: true }, (keeper) => {
        assert.deepEqual(asked(keeper), []);
        assert.deepEqual(keeper.getState().boards, {});
      });
    }],

    ['without encryption the boards are imported without their links', async () => {
      await run('unsealed', { answer: true, encryption: false }, (keeper) => {
        const { boards } = keeper.getState();
        assert.equal(Object.keys(boards).length, 3);
        assert.deepEqual(Object.values(boards).map((board) => board.link), [null, null, null]);
        assert.ok(!fs.readFileSync(library('unsealed'), 'utf8').includes('share_link_id'));
      });
    }],

    ['a missing or unexpected file is skipped silently', async () => {
      const broken = path.join(temp, 'broken-settings.json');
      fs.writeFileSync(broken, 'not json');
      for (const officialSettings of [path.join(temp, 'no-such-file'), temp, broken]) {
        await run('none', { officialSettings, answer: true }, (keeper) => {
          assert.deepEqual(asked(keeper), []);
          assert.deepEqual(keeper.getState().boards, {});
          assert.equal(keeper.getState().importOffered, false);
        });
      }
    }],
  ];
};
