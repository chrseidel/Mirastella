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

// Whitespace or a control character anywhere: the URL parser would drop or encode it, so that
// text after a link (such as the password line of an invite) would pass as part of it.
const UNSAFE = /[\s\p{Cc}]/u;

// `shareLink` is the URL as the parser normalised it, never the text as given.
function parseBoardUrl(url) {
  if (typeof url !== 'string' || UNSAFE.test(url) || !isMiroOrigin(url)) return null;
  const { pathname, searchParams, username, password, href } = new URL(url);
  if (username || password) return null;
  const match = BOARD_PATH.exec(pathname);
  if (!match) return null;
  let boardId;
  try {
    boardId = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  return { boardId, shareLink: searchParams.has('share_link_id') ? href : null };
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

// What is copied to invite someone to a board, in the language of `t`.
function inviteText(link, password, t) {
  return password ? `${link}\n${t('invite.password', { password })}` : link;
}

module.exports = { parseBoardUrl, boardUrl, isMiroOrigin, cleanTitle, inviteText };
