# Acceptance: the sidebar concept

The concept is "Board-Navigation Sidebar-Konzept" (8 December 2026), pages 5 and 6. The design
`2026-12-08-sidebar-redesign-design.md` lists where this app differs from it on purpose. Checked on
9 December 2026 at commit `67780e0` (branch `build-v1`):

- `npm test`: 149/149 passed
- `npm run e2e`: 182/182 passed
- `npm run shots`: 60 pictures
- `npm run package`: the bundle holds the five Geist fonts and `OFL.txt`

Tests are named as `file: test name`, from `test/e2e/`. Pictures are in `dist/shots/`.

Every test runs against stand-in Miro pages, without a network. **None of this has been tried
against real Miro.** The selectors are those recorded from Miro earlier. See the README, "If Miro
changes its password prompt".

## The criteria

| # | Criterion | Met? | Evidence |
|---|---|---|---|
| 1 | The sidebar is 10 % wide, never narrower than 232 px or wider than 320 px, can be dragged, and keeps its width after a reload | Yes | `look`: "the sidebar takes a tenth of the window" (1440 → 232, 2900 → 290, 3600 → 320) and "a dragged width is kept within 232 to 320 and survives a restart"; `layout`: "dragging the handle resizes the sidebar, within its limits…" and "width and collapsed state survive a restart". Pictures `*-open-1440.png` and `*-open-880.png` |
| 2 | "Recent" always shows exactly the boards in memory (at most 5), the current one first, with ⌥1–⌥5 | Yes, with ⌃1–⌃5 (a deliberate difference) | `recent`: "Recent lists exactly the boards in memory, current first, with ⌃1 to ⌃5; the dots agree", "a sixth board drops the oldest from Recent…", "⌃1 to ⌃5 open Recent from the menu; ⌃2 goes back to the board before", "a crashed board leaves Recent…". Picture `de-light-open-1440.png` against figure 1 |
| 3 | Boards in memory open with no visible loading state; all others show "lädt" and the 2 px bar | Yes | `recent`: "a board in memory opens with no loading state, and moves to the top" (a MutationObserver sees no loading class or bar) and "a board not in memory shows „lädt“ and the 2 px bar until it has loaded" (2 px, in the top bar and under the row). `pool`: "a loaded board is shown again from the sidebar without a new load". Picture `de-*-loading-1440.png` |
| 4 | The green dot in the tree is in sync with "Recent" | Yes | `recent`: the first two tests, and "a crashed board leaves Recent and its dot at once", "a hidden board whose page goes to Miro home leaves Recent" |
| 5 | Protected boards show a lock; after unlocking, an open lock until sign-out | Yes, "until sign-out" taken as until the app quits (per the design) | `recent`: "a board that asks for a password is protected; passing the prompt opens its lock until quit", "after a restart Recent is empty and every lock is closed again", "a board is no longer unlocked once Miro asks again or once it is removed"; `unlock`: "an unlocked board stays open until quit", "a board that opens without asking takes the card away" (open lock, fixed in this task); `card`: "Enter saves and closes…" (open lock for an open board given a password, fixed in this task). Picture `de-light-open-1440.png`: Roadmap 2027 has dot and open lock, Stakeholder-Map a closed lock, as in figure 1 |
| 6 | The password prompt appears in the board area, the field has autofocus, Enter unlocks | Yes | `unlock`: "a prompt without a saved password brings the card, focused, with the box ticked", "a wrong password: red border and a message, no shake…" (Return key), "the right one opens the board…", "a protected board shows the card at once…". Pictures `de-dark-unlock*-1440.png` against figure 2 |
| 7 | Search filters from the first character across all levels and shows the path; Esc brings the tree back | Yes | `recent`: "in the results ↑ ↓ choose, Enter opens and Esc brings the tree back" (one character, a board in a folder with its path); `sidebar`: "search lists matching boards; clearing it brings the tree back". Picture `de-*-search-1440.png` (paths two levels deep) against figure 3 |
| 8 | Renaming and creating in the row; drag and drop with an insertion line and auto-expand after 600 ms | Partly: boards cannot be renamed | `organise`: "F2 renames a folder in its row, the name selected…", "+ offers a new folder, made in its row…", "New folder inside…", "a drag dims its row, draws a line with a circle…", "a folder held under a drag is outlined and opens after 600 ms…", "the order is as it was after a restart". Pictures `de-*-new-folder`, `-drag`, `-drag-folder`, `-menu`, `-add-1440.png` against figure 3. **Not met for boards:** only folders have Rename, because Miro's next page title would overwrite a board's name (a decision in the plan, Task 5; it is not in the design's list of differences) |
| 9 | `[` collapses to 52 px; shortcuts keep working | Yes, with `[` only while the sidebar has the focus, and ⇧⌘B everywhere (a deliberate difference) | `layout`: "collapsing leaves a 52 px rail beside the view…"; `look`: "collapsed, a 52 px rail starts below the full-width top bar"; `recent`: "[ toggles the sidebar only from within it, and not while typing…", "collapsed, the rail keeps up to five boards as initials with their dot" (now with ⌃2 pressed while collapsed, added in this task), "⌘K focuses the search and opens a collapsed sidebar…". Pictures `*-collapsed-*.png` against figure 3 |
| 10 | Light/dark follows the system; the switch overrides it and is saved | Yes | `look`: "the tokens follow the theme; System follows the system", "View > Theme switches, and the choice survives a restart"; `recent`: "the footer has the legend, the language and the theme buttons" (the footer button switches and saves). Pictures in light and dark |
| 11 | Fully usable by keyboard; a screen reader names protection and memory state | Keyboard: yes, by test. Screen reader: **only the user can check** | Keyboard: `recent`: "the tree is a tree with one tab stop; ← → ↑ ↓ and Enter move, open and close", "⌘K…", "in the results ↑ ↓…"; `organise`: "⋯ shows on hover and on focus…", "the menu works with arrows, Enter and Esc…" (⇧F10), "⌫ on a row deletes at once…", "Move to… lists the places…" (moving without a mouse); `card`/`unlock`: Enter and Esc. Labels: `recent` checks names such as "Bravo, in memory", "slow=, lädt", "Locked Board, passwortgeschützt, im Speicher" and "…, entsperrt, im Speicher". Whether VoiceOver reads them well, and whether moving through the tree sounds right, has not been tried |

## Only the user can check

- **VoiceOver.** The test checks the roles (`tree`, `treeitem`, `aria-level`, `aria-expanded`,
  `aria-selected`, `listbox` for results) and the names. Listening to them in use is not tested.
- **Real Miro.** Covered by stand-in pages only:
  - the unlock card filling Miro's prompt, and the wrong-password detection
  - the 15-second fallback
  - "opened" being recognised by Miro's board controls
  - the open lock for a board Miro lets in without asking, which depends on that same recognition
- **The packaged app's Keychain question** after repackaging (README, "Package").
- **The `.before-redesign` copy on the real library.** Making it is tested (`test/unit/store.test.js`);
  copying it back by hand is not.

## Other concept rules, not acceptance criteria

- **Muted text contrast, at least 4.5:1:** worked out from the tokens, not tested.
  - Light theme: 5.49 on the sidebar, 4.98 on hover, 4.62 on the selected row.
  - Dark theme: 6.82, 5.78 and 5.13.
- **`prefers-reduced-motion`:** `style.css` turns off the chevron rotation and the bar animation
  under it. **No test.**
- **Focus ring only on `:focus-visible`:** not tested separately.

## Differences from the figures, seen in the pictures

1. **A locked board is in "Recent", with a dot (figure 2 shows neither).** Miro checks the
   password on its own page, so that page has to load behind the card, and it then counts as in
   memory. This follows the design's rule that Recent is exactly the pages in memory. A board
   waiting for its password therefore takes one of the five places. Changing it would be a larger
   change, so it is reported here, not changed.
2. **The top bar has more in it than the figures:** back and forward, Copy invite and Edit
   password, as the design asks. Behind it is a stand-in page ("MIRO-BOARD (STAND-IN)"), not Miro.
3. **An Inbox ("Eingang") folder sits at the end of the tree.** It is not in the figures.
4. **Several pictures show a hover on "Produkt", with its ⋯.** This is a leftover of the drag
   pictures' mouse position, not a state the app gets into by itself.
5. **"Retro Sprint 48" has a lock in the pictures after the password-card pictures.** Those
   pictures save a password for it, which marks it protected.
