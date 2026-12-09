# Boardkeeper

A small macOS app around miro.com that keeps boards in your own folder tree and remembers
their share links and passwords. It is built for one user on one Mac, for personal use. It is
not distributed, signed with a developer certificate or notarized.

Whether Miro's terms of service allow an app like this has **not been checked**.

## Start

    npm install
    npm start

## What it does

- **Sidebar:** folders, subfolders, an Inbox for new boards, favorites, search, drag and drop.
  Right-click for New Folder, Rename, Delete, Favorite and Remove from Boardkeeper. Drag its
  edge to resize it; ⇧⌘B hides or shows it.
- **Merged title bar:** the top row holds the traffic lights, back and forward, the board's
  path, Copy invite and Edit password.
- **Keys:**

  | Key | Does |
  |---|---|
  | ⌥⌘← / ⌥⌘→ | Back / forward through the boards viewed since the app started |
  | ⌘L | Open the board link on the clipboard |
  | ⇧⌘H | Miro home |
  | ⇧⌘B | Toggle the sidebar |

- **Loaded boards:** up to 5 pages (boards, and Miro home) stay loaded, so switching back is
  immediate. The least recently shown one is closed first.
- **Passwords:** after you type a board password and the board opens, the top bar offers to
  save it. A saved password is filled in once per prompt; if Miro rejects it, the top bar says
  so and you type it yourself. Edit password shows a card in place of the board that reveals,
  copies, changes or deletes it (Esc closes it); a deletion can be undone for 6 seconds. Copy
  invite copies the board's link, plus the password if one is saved.
- **Import:** if the official Miro app's saved tabs are found on a start, Boardkeeper offers
  once to import them into a folder named "Imported". The Miro app's file is only read.

## Where data lives

Everything is in `~/Library/Application Support/boardkeeper/`:

- `library.json`: folders, board titles, settings, and the share links and passwords, both
  encrypted.
- `Partitions/boardkeeper/`: the Miro sign-in (cookies and site data). Chromium's cache and
  history in there can hold the share links of opened boards **in plain text**, as the URLs of
  the pages it loaded; only `library.json` encrypts them.
- `library.json.damaged-<time>`: a library that could not be read is kept under this name and
  a new one is started. If the file cannot be read at all (its permissions, say), the app says
  so and quits, and leaves the file as it is.

The encryption key is in the macOS Keychain, as `boardkeeper Safe Storage`. A copy of
`library.json` without that Keychain entry keeps its folders and titles, but its links and
passwords cannot be decrypted.

The official Miro app's file, read for the import, is
`~/Library/Application Support/RealtimeBoard/settings.json`.

## Package

    npm run package

This writes `dist/Boardkeeper-darwin-arm64/Boardkeeper.app` (Apple silicon only). Copy it to
`/Applications` if you like. Quit the app before replacing it.

The packaged app and `npm start` share the same data and Keychain entry, so run only one at a
time. Both take the name `boardkeeper` from `package.json`. **Do not rename it or add a
`productName`:** the app would then look for another data folder and another Keychain entry,
and the saved library and passwords would seem to be gone.

The first time the packaged app needs the key, macOS may ask whether it may use
`boardkeeper Safe Storage`, because it is not the program that created the entry. It may ask
again after repackaging. Choose Always Allow. If you deny it, links and passwords cannot be
read until you allow it.

The bundle holds only `src/` and `package.json`. A runtime dependency, if one is ever added,
needs the `--ignore` pattern of the `package` script to let it through.

## Update Electron

Electron is pinned to an exact version and nothing updates it by itself. It runs a web page,
so update it now and then:

    npm install --save-dev --save-exact electron@latest
    npm test
    npm run e2e
    npm run package

Then try it on a real board: the tests use fake pages and a fake Keychain.

## If Miro changes its password prompt

Password help finds Miro's prompt by these `data-testid` attributes, listed at the top of
`src/preload/miro.js`:

| `data-testid` | Meaning |
|---|---|
| `rtb-password-access-input__input` | The password field |
| `rtb-password-access-input__set-btn` | The submit control |
| `rtb-password-access-input__status` | The wrong-password message |
| `rtb-password-access-input__spinner` | The check is running |
| `canvas-controls-wrapper`, `board-title` | The board has opened |

If Miro renames one, filling or the offer to save stops working, without an error message.
Boards still open and you type the password yourself; Edit password and Copy still work.
Inspect the prompt, update the selectors, and update the fake page in `test/e2e/fixtures/`.

Board tracking also relies on board addresses of the form `miro.com/app/board/<id>/` and on
page titles (`src/core/urls.js`).

A known limit: a saved password goes to whatever prompt a miro.com page shows at that board's
address. A hostile script running on miro.com could imitate one and read the password.

## Tests

    npm test        # unit tests
    npm run e2e     # inside Electron, without a network or the real Keychain
