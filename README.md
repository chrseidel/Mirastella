# Mirastella

A small macOS app around miro.com that keeps boards in your own folder tree and remembers
their share links and passwords. It is not signed with a developer certificate or notarized.

Whether Miro's terms of service allow an app like this has **not been checked**.

## Install

Download a file from the latest release on the repository's Releases page.

**Mac:** the `.dmg`, `arm64` for Macs with Apple silicon (M1 and later), `x64` for Intel Macs.
Open it and drag Mirastella onto Applications.

**Windows:** `Mirastella-<version>-x64-Setup.exe` (64-bit; it runs on Windows on ARM too). Run it;
Mirastella installs for your user, without admin rights, and appears in the Start menu. Data lives
in `%APPDATA%\mirastella`; passwords are encrypted with your Windows login. Shortcuts use Ctrl
where the Mac uses ⌘.

## First start

Mirastella is not signed with a developer certificate, so macOS and Windows warn you before it
runs. The steps below get past that warning. Follow them only for a file you downloaded from this
repository's Releases page. You need to repeat them after installing a new version.

### Mac

macOS says "Mirastella Not Opened", "Apple could not verify…" or that the app "is damaged and
should be moved to the Trash".

First drag Mirastella from the disk image onto Applications. Then open the Terminal app
(press ⌘Space, type `Terminal`, press Enter), paste this line and press Enter:

```bash
xattr -dr com.apple.quarantine /Applications/Mirastella.app
```

It prints nothing when it works. Now start Mirastella as usual. The command removes the
"downloaded from the internet" mark from Mirastella only; it changes no setting of your Mac.

Without the Terminal: try to open Mirastella once and close the warning (do not move it to the
Trash). Then open System Settings, Privacy & Security, scroll down and choose "Open Anyway" beside
Mirastella. This does not help if macOS says the app is damaged; use the command above.

### Windows

- **The browser holds the download back:** in the list of downloads, open the menu beside the file
  and choose "Keep" (Edge may then ask again under "Show more": "Keep anyway").
- **"Windows protected your PC" (SmartScreen):** choose "More info", then "Run anyway".
- **No "Run anyway" button:** right-click the Setup file, choose Properties, tick "Unblock" at the
  bottom, choose OK and run it again.
- **"This app can't run on your PC":** check the file's size. If it is much smaller than on the
  Releases page (0 bytes, say), the download did not finish; download it again.

On a company computer, or with Windows 11's Smart App Control switched on, an unsigned app may be
blocked without any way past it for a single file. Ask your IT department.

## Start from source

    npm install
    npm start

## Release

Pushing a tag builds both Mac disk images and the Windows installer and publishes them as a release:

    git tag v0.2.0 && git push origin v0.2.0

`.github/workflows/release.yml` runs the unit tests, packages the app for `arm64` and `x64` on
macOS runners and for Windows `x64` on a Windows runner, and attaches the two `.dmg` files and
the installer. "Run workflow" on the Actions tab builds them without publishing. Locally,
`PLATFORM` (`darwin` or `win32`) and `ARCH` (`arm64` or `x64`) choose what `npm run package`
builds, `scripts/make-dmg.sh <arch> <file.dmg>` makes a disk image, and on Windows
`npm run installer` makes `dist/Mirastella-Setup.exe`. The Windows version has been built only by
that workflow; the e2e tests run on macOS only.

## What it does

- **Sidebar:** "Recent" at the top, then "All boards": folders, subfolders and an Inbox for new
  boards, in the order you give them. Search, drag and drop, and a footer with the legend of the
  two signals, the language button (DE/EN) and the theme button.
  - **Recent** lists exactly the boards held in memory (up to 5), in a fixed order (a new board goes on top; opening one does not move it), with ⌃1 to
    ⌃5. They open at once. Miro home does not count. It is empty after a start.
  - **Signals:** a green dot means in memory; a lock means password protected, an open lock that
    the board opened in this run. They also go into each row's screen-reader name.
  - **Width:** a tenth of the window, at least 232 px and at most 320 px. Drag the edge to change
    it; the width is kept. ⇧⌘B (or `[` while the sidebar has the focus) collapses it to a 52 px
    rail with search and the Recent boards as initials.
  - **Open by link:** the "Open board" button beside the sidebar toggle (an icon on the rail) shows a field
    under the top bar. A board link on the clipboard is filled in and selected; Enter opens the
    board, and a new one goes to the Inbox. Esc or the button again closes the field.
  - **Organise:** hover a row or give it the focus for its ⋯ menu (also right-click or ⇧F10):
    Rename (folders only, F2), New folder inside, Move to…, Set password, Delete (⌫). Boards take
    their name from Miro, so they have no Rename. The + beside "All boards" offers "New folder" and
    "Add board by link" (a link or a whole invite text). Names are typed in the row: Enter saves,
    Esc discards. Drag shows a line where the row will go; holding over a closed folder opens it
    after 600 ms.
  - **Delete** happens at once and shows a toast at the foot of the sidebar for 6 seconds. Undo
    brings back everything deleted while it showed, passwords included. Deleting a folder moves its
    boards to the Inbox. There is no ⌘Z for this, and nothing can be undone after a quit.
- **Top bar:** back and forward, the board's folder path, its state ("In memory", "Loading…" with
  a 2 px bar, "Password protected"), Copy invite and Edit password.
- **Language:** German or English for all of the app's text, menus and messages included. A first
  start follows the macOS language (German if it is German, otherwise English). Switch with the
  DE/EN button or View > Language; it applies at once and is kept. Miro's own pages follow Miro's
  settings.
- **Theme:** View > Theme: System (the default; follows macOS), Light or Dark. The footer button
  switches between light and dark. The choice is kept. It sets the app's appearance, so Miro pages
  that follow the system follow it too.
- **Keys:**

  | Key | Does |
  |---|---|
  | ⌘K | Search (opens a collapsed sidebar); ↑ ↓ choose, Enter opens, Esc clears |
  | ⌃1 … ⌃5 | Open a Recent board; ⌃2 goes back to the board before |
  | ⇧⌘B | Collapse or expand the sidebar |
  | `[` | The same, while the sidebar has the focus and no field is typed in |
  | ↑ ↓ ← → Enter | Move in the tree, close / open a folder or go to its parent, open a board |
  | F2, ⌫, ⇧F10 | Rename, delete, open the ⋯ menu of the focused row |
  | ⌥⌘← / ⌥⌘→ | Back / forward through the boards viewed since the app started |
  | ⌘L | Open the board link on the clipboard |
  | ⇧⌘H | Miro home |

  Every shortcut needs ⌘ or ⌃, apart from those in the sidebar, so typing in a Miro board is never
  taken. Recent uses ⌃1–⌃5, not ⌥1–⌥5, because ⌥5 and ⌥6 type brackets on a German keyboard.
- **Links:** a link on a board opens in your default browser (web and mail links only). A link to
  another board opens in Mirastella, and sign-in windows stay in the app.
- **Closing the window:** it does not quit the app. On a Mac the window hides and the app stays in
  the Dock; click the Dock icon to bring it back. On Windows the window minimizes and stays in
  the taskbar. Loaded boards stay loaded and a sign-in window closes with the main window. To quit,
  use ⌘Q on a Mac or File > Quit (Ctrl+Q) on Windows. Logging off or shutting down Windows quits
  the app as well. ⌘W closes the window in the same way.
- **Loaded boards:** up to 5 pages (boards, and Miro home) stay loaded, so switching back is
  immediate. The least recently shown one is closed first.
- **Passwords:** a board counts as protected once Miro has asked for its password or one is
  saved.
  - **Saved password:** filled in by itself, with no card. If Miro rejects it, the top bar says so
    and you type the password into Miro's own prompt; the new one is offered for saving.
  - **No saved password:** a card takes the place of Miro's prompt, in the board area: type the
    password and press Enter. "Save password" is ticked by default; the password is saved only
    once the board has opened. A wrong one gives a red frame and "Wrong password".
  - **Signed out of Miro:** when a board without a saved password asks for one, the app checks
    whether Miro still has you signed in. If not, the card offers "Sign in" instead: Miro's sign-in
    page opens, and afterwards you are back at the board and the loaded boards are loaded again.
    "Enter the password instead" brings the password card. If the check gets no answer, the password
    card shows as usual.
  - **Fallback:** if Miro neither opens the board nor answers within 15 seconds, the card gives way
    to Miro's own prompt. "Show Miro's prompt" and Esc do the same at once. A password typed there
    is offered for saving in the top bar once the board opens.
  - The typed password passes through the app's own window on its way to Miro. It is never logged,
    and stored only encrypted.
  - **Edit password** (and Set password in the ⋯ menu) shows a card in the board area. It reveals,
    copies, changes or deletes the saved password; Esc closes it. A deletion can be undone for
    6 seconds. Copy invite copies the board's link, plus the password if one is saved.
- **Import:** if the official Miro app's saved tabs are found on a start, Mirastella offers
  once to import them into a folder named "Imported". The Miro app's file is only read.

## Where data lives

Everything is in `~/Library/Application Support/mirastella/` on a Mac and `%APPDATA%\mirastella\` on Windows:

- `library.json`: folders, board titles, settings, and the share links and passwords, both
  encrypted.
- `Partitions/mirastella/`: the Miro sign-in (cookies and site data). Chromium's cache and
  history in there can hold the share links of opened boards **in plain text**, as the URLs of
  the pages it loaded; only `library.json` encrypts them.
- `library.json.damaged-<time>`: a library that could not be read is kept under this name and
  a new one is started. If the file cannot be read at all (its permissions, say), the app says
  so and quits, and leaves the file as it is.

The encryption key is in the macOS Keychain, as `mirastella Safe Storage` (on Windows it is protected by your Windows login). A copy of
`library.json` without that Keychain entry keeps its folders and titles, but its links and
passwords cannot be decrypted.

The official Miro app's file, read for the import, is
`~/Library/Application Support/RealtimeBoard/settings.json`.

## Package

The icon is `build/Mirastella.icns` (from the Mirastella-macOS-Icon set; the vector master is beside it).

    npm run package

This writes `dist/Mirastella-darwin-arm64/Mirastella.app` (Apple silicon only). Copy it to
`/Applications` if you like. Quit the app before replacing it.

The packaged app and `npm start` share the same data and Keychain entry, so run only one at a
time. Both take the name `mirastella` from `package.json`. **Do not rename it or add a `productName`:**
the app would then look for another data folder and another Keychain entry, and the saved
library and passwords would seem to be gone.

The first time the packaged app needs the key, macOS may ask whether it may use
`mirastella Safe Storage`, because it is not the program that created the entry. It may ask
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
| `icon-button-close-sidebar` | Miro's own sidebar, which is closed once when a board opens (within 10 seconds); one you open again stays open |

If Miro renames one, filling or the offer to save stops working, or Miro's sidebar stays open, without an error message.
Boards still open and you type the password yourself; Edit password and Copy still work.
Inspect the prompt, update the selectors, and update the fake page in `test/e2e/fixtures/`.

Board tracking also relies on board addresses of the form `miro.com/app/board/<id>/` and on
page titles (`src/core/urls.js`).

A known limit: a saved password goes to whatever prompt a miro.com page shows at that board's
address. A hostile script running on miro.com could imitate one and read the password.

## Tests

    npm test        # unit tests
    npm run e2e     # inside Electron, without a network or the real Keychain
    npm run shots   # pictures of the app with invented data, in dist/shots/

All three use a temporary folder, never your data. `docs/acceptance.md` lists the design's
acceptance criteria and the test or picture that shows each.
