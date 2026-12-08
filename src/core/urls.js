const MIRO_ORIGIN = 'https://miro.com';
const BOARD_PATH = /^\/app\/board\/([^/]+)\/?$/;
const TITLE_SUFFIX = /(, Visual Workspace for Innovation| - Miro)$/;
// A generic page title starts with one of these, or has a segment that is just "Miro".
const GENERIC_TITLE = /^(Miro|Sign in|Sign up|Log in)( \||$)|\| Miro( \||$)/;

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
  if (title === '' || GENERIC_TITLE.test(title)) return null;
  return title;
}

// What is copied to invite someone to a board.
function inviteText(link, password) {
  return password ? `${link}\nPassword: ${password}` : link;
}

module.exports = { parseBoardUrl, boardUrl, isMiroOrigin, cleanTitle, inviteText };
