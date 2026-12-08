// The visual foundation: tokens per theme, fonts, icons, and the frame's measures.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Menu, nativeTheme } = require('electron');
const { startApp, waitFor, inPage, close } = require('./helpers');

const WIDTH = 1440;
const HEIGHT = 900;
const TOP = 52; // the top bar, merged with the title bar
const RAIL = 52; // the collapsed sidebar
const LIGHT = { x: 20, y: (TOP - 14) / 2 }; // the first traffic light
const LIGHTS_END = LIGHT.x + 64; // nothing to the left of this in the top bar but the traffic lights
const ICONS = ['chevron', 'board', 'lock', 'lockOpen', 'search', 'sidebar', 'more', 'plus', 'theme', 'back', 'forward'];

exports.tests = (temp) => {
  const dir = path.join(temp, 'look');
  let keeper;
  const ui = (code) => inPage(keeper.win.webContents, code);
  const saved = () => JSON.parse(fs.readFileSync(path.join(dir, 'library.json'), 'utf8'));
  const box = (selector) => ui(`document.querySelector('${selector}').getBoundingClientRect().toJSON()`);
  const token = (name) => ui(`getComputedStyle(document.documentElement).getPropertyValue('${name}').trim()`);
  const themeItem = (label) => Menu.getApplicationMenu().items
    .find((item) => item.label === 'View')?.submenu.items.find((item) => item.label === 'Theme')
    ?.submenu.items.find((item) => item.label === label);

  async function start(width = WIDTH) {
    keeper = await startApp(dir);
    keeper.win.setContentSize(width, HEIGHT);
    await waitFor(async () => await ui('innerWidth') === width && await ui('Boolean(window.keeper && document.documentElement.dataset.theme)'),
      'the window size and the first state');
  }

  async function viewIs(expected) {
    let seen;
    await waitFor(() => {
      seen = keeper.view.getBounds();
      return Object.entries(expected).every(([key, value]) => seen[key] === value);
    }, 'the view bounds').catch(() => assert.deepEqual(seen, expected));
  }

  // Every control and text in the top 52 px, with its box.
  const topRow = () => ui(`[...document.querySelectorAll('button, input, #breadcrumb, #status, .sidebar-title')]
    .map((element) => ({ name: element.id || element.className, ...element.getBoundingClientRect().toJSON() }))
    .filter((box) => box.width > 0 && box.height > 0 && box.top < ${TOP})`);
  async function clearOfLights(what) {
    for (const seen of await topRow()) {
      assert.ok(seen.left >= LIGHTS_END, `${what}: ${seen.name} at x ${seen.left}`);
      assert.ok(seen.bottom <= TOP, `${what}: ${seen.name} reaches y ${seen.bottom}`);
    }
  }

  return [
    ['the tokens follow the theme; System follows the system', async () => {
      await start();
      assert.equal(await ui('document.documentElement.dataset.theme'), 'system');
      assert.equal(nativeTheme.themeSource, 'system');
      const system = nativeTheme.shouldUseDarkColors ? '#161615' : '#F6F6F4';
      assert.equal((await token('--nav-bg')).toUpperCase(), system);

      await ui('window.keeper.setTheme("dark")');
      await waitFor(async () => await ui('document.documentElement.dataset.theme') === 'dark', 'the dark theme');
      assert.equal(nativeTheme.themeSource, 'dark');
      assert.equal((await token('--nav-bg')).toUpperCase(), '#161615');
      assert.equal((await token('--accent')).toUpperCase(), '#8EA2FF');
      assert.equal(await ui('getComputedStyle(document.querySelector("aside")).backgroundColor'), 'rgb(22, 22, 21)');

      await ui('window.keeper.setTheme("light")');
      await waitFor(async () => await ui('document.documentElement.dataset.theme') === 'light', 'the light theme');
      assert.equal(nativeTheme.themeSource, 'light');
      assert.equal((await token('--nav-bg')).toUpperCase(), '#F6F6F4');
      assert.equal((await token('--text-muted')).toUpperCase(), '#65645E');
      assert.equal(await ui('getComputedStyle(document.querySelector("aside")).backgroundColor'), 'rgb(246, 246, 244)');
      assert.equal(saved().theme, 'light');
      await ui('window.keeper.setTheme("purple")'); // ignored
      assert.equal(saved().theme, 'light');
    }],

    ['View > Theme switches, and the choice survives a restart', async () => {
      assert.equal(themeItem('Light').checked, true);
      themeItem('Dark').click();
      await waitFor(async () => await ui('document.documentElement.dataset.theme') === 'dark', 'the dark theme');
      assert.equal(themeItem('Dark').checked, true);
      await close(keeper);
      nativeTheme.themeSource = 'system'; // as a fresh start finds it
      await start();
      assert.equal(await ui('document.documentElement.dataset.theme'), 'dark');
      assert.equal(nativeTheme.themeSource, 'dark');
      assert.equal((await token('--nav-bg')).toUpperCase(), '#161615');
      themeItem('System').click();
      await waitFor(() => nativeTheme.themeSource === 'system', 'the system theme');
      assert.equal(saved().theme, 'system');
    }],

    ['Geist and Geist Mono come from the app itself', async () => {
      const loaded = await ui(`(async () => {
        const faces = [...await document.fonts.load('13px Geist'), ...await document.fonts.load('600 13px Geist'),
          ...await document.fonts.load('11px "Geist Mono"')];
        await document.fonts.ready;
        return { check: document.fonts.check('13px Geist') && document.fonts.check('11px "Geist Mono"'),
          faces: faces.map((face) => [face.family.replaceAll('"', ''), face.weight, face.status]) };
      })()`);
      assert.equal(loaded.check, true);
      assert.deepEqual(loaded.faces, [['Geist', '400', 'loaded'], ['Geist', '600', 'loaded'], ['Geist Mono', '400', 'loaded']]);
      const body = await ui('getComputedStyle(document.body).fontFamily');
      assert.match(body, /^"?Geist"?,/);
      assert.equal(await ui('getComputedStyle(document.body).fontSize'), '13px');
    }],

    ['every icon is a line drawing in the current colour', async () => {
      const icons = await ui(`${JSON.stringify(ICONS)}.map((name) => {
        const svg = icon(name);
        const strokes = [...svg.querySelectorAll('*')].map((part) => part.getAttribute('stroke') ?? svg.getAttribute('stroke'));
        return { name, tag: svg.tagName, size: Number(svg.getAttribute('width')), parts: svg.children.length,
          strokes: [...new Set(strokes)], hidden: svg.getAttribute('aria-hidden') };
      })`);
      for (const seen of icons) {
        assert.equal(seen.tag, 'svg', seen.name);
        assert.ok(seen.size >= 12 && seen.size <= 16, `${seen.name} is ${seen.size}`);
        assert.ok(seen.parts > 0, seen.name);
        assert.deepEqual(seen.strokes, ['currentColor'], seen.name);
        assert.equal(seen.hidden, 'true', seen.name);
      }
      assert.equal(await ui('(() => { try { icon("nope"); return false; } catch { return true; } })()'), true);
    }],

    ['the top bar is 52 px high, over the Miro view; the sidebar takes a tenth of the window', async () => {
      assert.deepEqual(keeper.win.getWindowButtonPosition(), LIGHT);
      const bar = await box('header');
      assert.deepEqual([bar.top, bar.height], [0, TOP]);
      const head = await box('aside .titlebar');
      assert.deepEqual([head.top, head.height], [0, TOP]);
      // 10 % of 1440 is below the minimum.
      await viewIs({ x: 232, y: TOP, width: WIDTH - 232, height: HEIGHT - TOP });
      assert.equal(bar.left, 232);
      await clearOfLights('open');
      await close(keeper);
      for (const [width, sidebar] of [[2900, 290], [3600, 320]]) {
        await start(width);
        await viewIs({ x: sidebar, y: TOP, width: width - sidebar, height: HEIGHT - TOP });
        assert.equal((await box('aside')).width, sidebar);
        await close(keeper);
      }
    }],

    ['a dragged width is kept within 232 to 320 and survives a restart', async () => {
      await start();
      await ui('window.keeper.setSidebar({ width: 900 })');
      await viewIs({ x: 320, y: TOP, width: WIDTH - 320, height: HEIGHT - TOP });
      await ui('window.keeper.setSidebar({ width: 10 })');
      await viewIs({ x: 232, y: TOP, width: WIDTH - 232, height: HEIGHT - TOP });
      await ui('window.keeper.setSidebar({ width: 300 })');
      await viewIs({ x: 300, y: TOP, width: WIDTH - 300, height: HEIGHT - TOP });
      await close(keeper);
      await start();
      await viewIs({ x: 300, y: TOP, width: WIDTH - 300, height: HEIGHT - TOP });
      assert.equal((await box('aside')).width, 300);
    }],

    ['collapsed, a 52 px rail starts below the full-width top bar', async () => {
      await ui('document.querySelector("#toggle-sidebar").click()');
      await viewIs({ x: RAIL, y: TOP, width: WIDTH - RAIL, height: HEIGHT - TOP });
      const rail = await box('aside');
      assert.deepEqual([rail.left, rail.top, rail.width, rail.height], [0, TOP, RAIL, HEIGHT - TOP]);
      const bar = await box('header');
      assert.deepEqual([bar.left, bar.top, bar.width, bar.height], [0, 0, WIDTH, TOP]);
      // The toggle stays, at the top of the rail.
      const toggle = await box('#toggle-sidebar');
      assert.ok(toggle.top >= TOP && toggle.right <= RAIL && toggle.width > 0, JSON.stringify(toggle));
      await clearOfLights('collapsed');
      await ui('document.querySelector("#toggle-sidebar").click()');
      await viewIs({ x: 300, y: TOP, width: WIDTH - 300, height: HEIGHT - TOP });
      await close(keeper);
    }],
  ];
};
