# Design notes and measurements

How the plugin chooses its behavior, with measurements taken from the built-in composer and from prototypes on Pi Roam 1.11.0 in headless Chromium. The shipped plugin is the stateless unfold described under [Final plugin](#final-plugin).

## Built-in composer behavior

These are the built-in behaviors the plugin builds on. They were measured on Pi Roam 1.11.0; "inferred" marks facts read from the composer's source.

### When a paste becomes a block

- A pasted text becomes a block when it has more than 10 lines, counting `\n`. Ten lines stay plain text; 11 lines become a block.
- A trailing newline adds a line: 10 lines plus a final newline is also a block.
- Length does not matter: 9 lines totaling 5,000 characters stay plain text.
- Only a paste event makes a block. Dragging text in and Cmd/Ctrl+Shift+V give plain text (inferred).

### What a block holds

- A block is a chip with `kind: "paste"`, `id`, `label` and `text`. `label` is the line count, for example `300 lines`. `text` equals the pasted text character for character.
- Drafts live in the browser's `localStorage`, with a key of the form `pi.page-slot:<person>:pi.transcript.draft:<person>:<session>/1`. Every change is written at once.
- On send, `id` is dropped and only `text` enters the message, with no separator added. A 300-line, 27,400-character paste arrives character for character equal to the original.
- A paste of 4,000 lines (about 400 KB) unfolds in roughly 80 to 120 ms on a desktop viewport and about 400 ms on a phone viewport, where the finger also rests for 300 ms.

### Press, Backspace, drag and undo

- A mouse press selects a block for removal and places the caret after it. The live region announces `N lines, pasted text, selected. Press Backspace to remove it`.
- With the caret after a block, the first Backspace selects it and the second removes it. With the completion list open, the first Backspace removes it directly (inferred).
- A mouse can drag a block to another position; the chip keeps its `id`. Touch cannot drag a block (`draggable` is `false`).
- One undo right after a paste turns the block back into plain text. Undo history lives in page memory, does not survive a reload, and clears after sending (inferred).

## Why a plugin

The plugin lives on Pi Roam's extension points instead of patching the built-in transcript:

| Approach | Upgrade | Uninstall | Cost |
| --- | --- | --- | --- |
| Plugin on existing extension points (chosen) | Survives Pi Roam upgrades, except when the built-in block shape or markers change | Turn the plugin off; the built-in is untouched | Relies on the built-in chip shape and DOM markers |
| Patch built-in `chips.tsx` / `composer.tsx` | Replaced by the next npm upgrade | Requires restoring from backup | Needs root on this machine; page code is built from `dist/` |

The plugin reads the built-in block's shape `{ kind: "paste", id, label, text }` and the page's markers `data-chip-id`, `data-chip-kind`, `data-composer`. It registers a composer part on the `controls` slot to reach the composer's actions, draws nothing, keeps no state, and does not subscribe to the composer's value.

## Final plugin

A press on a pasted block replaces it with its text in place, as one edit of the composer's value:

- The chip goes away and its text becomes ordinary words where the chip stood.
- The caret lands at the end of the text, and the field takes focus.
- The unfold is one undo step; Ctrl+Z restores the same block with the same `id`.
- The text stays words when the field loses focus. The plugin never folds it back.
- A finger's press on a block in the focused field is kept from the browser's own text selection, as the composer itself does.

Removed prototypes, kept here for the tradeoffs they measured:

- **Sheet editor.** A full-screen sheet on a phone would have shown 16 to 17 lines of text with the keyboard up, against 8 lines for a half-height sheet. A separate button and F2 entry were also tested. The final plugin removed the sheet, the button and the keyboard entry to stay stateless and small.
- **Inline fold.** An earlier inline variant let the field's text fold back into a block on blur. It was removed. Its measurements remain useful: the field shows 10 lines of an unfolded text (8 with a phone keyboard simulated), and a keystroke in the field costs about 10 ms at 26 KB, 22 ms at 104 KB and 62 ms at 348 KB on a desktop, against 11 to 12 ms per keystroke in the sheet's text box at 390 KB.

## Limits

- **Keyboard.** A block is not focusable, and the plugin adds no button and no key. A keyboard user can use the composer's own Ctrl+Z right after a paste.
- **Screen readers.** After an unfold, the field announces `Removed N lines`, the composer's own announcement when a block leaves the field. No real screen reader was used to check this.
- **Field height.** The field shows 10 lines, or 8 with a phone keyboard simulated.
- **Large texts.** Typing in an unfolded text slows with its size: 10 ms, 22 ms and 62 ms per keystroke at 26 KB, 104 KB and 348 KB.
- **Phones.** A phone viewport runs on the test machine's CPU; no real phone was used. A long press unfolds on release in headless Chromium.
- **Pi Roam versions.** A release that changes the paste block's shape or the page markers may stop the plugin.
- **Language.** The plugin ships no interface text; everything a person reads comes from the built-in composer.
