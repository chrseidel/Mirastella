const MIRO_ORIGIN = 'https://miro.com';
const BOARD_PATH = /^\/app\/board\/([^/]+)\/?$/;
const TITLE_SUFFIX = /(, Visual Workspace for Innovation| - Miro)$/;

function isMiroOrigin(url) {
  try {
    return new URL(url).origin === MIRO_ORIGIN;
  } catch {
    return false;
  }
}

function parseBoardUrl(url) {
  if (!isMiroOrigin(url)) return null;
  const { pathname, searchParams } = new URL(url);
  const match = BOARD_PATH.exec(pathname);
  if (!match) return null;
  let boardId;
  try {
    boardId = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  return { boardId, shareLink: searchParams.has('share_link_id') ? url : null };
}

function boardUrl(boardId) {
  const segment = encodeURIComponent(boardId).replaceAll('%3D', '=');
  return `${MIRO_ORIGIN}/app/board/${segment}/`;
}

// Returns null for generic Miro pages (home, sign-in), which name no board.
function cleanTitle(pageTitle) {
  const title = pageTitle.trim().replace(TITLE_SUFFIX, '').trim();
  if (title === '' || title === 'Miro' || /\| Miro\b/.test(title)) return null;
  return title;
}

module.exports = { parseBoardUrl, boardUrl, isMiroOrigin, cleanTitle };
