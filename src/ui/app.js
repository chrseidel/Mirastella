// The sidebar, header and footer. Titles come from the web: set text with textContent only.
const header = document.querySelector('header');

// `Folder / … / Title`
function breadcrumb(state, boardId) {
  if (!Object.hasOwn(state.boards, boardId)) return '';
  const board = state.boards[boardId];
  const names = [board.title];
  for (let at = board.folderId; Object.hasOwn(state.folders, at); at = state.folders[at].parentId) {
    names.unshift(state.folders[at].name);
  }
  return names.join(' / ');
}

window.keeper.onState((state, activeBoardId) => {
  header.textContent = breadcrumb(state, activeBoardId);
});
