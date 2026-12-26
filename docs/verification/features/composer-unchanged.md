# The composer around a paste

Everything else the composer does with chips and the field shows the same with the plugin as without it. The plugin's one change is the press on a pasted block. Each case runs the same steps without the plugin and with it, and fails unless the page shows the same. Every case runs in both looks, except the mouse drag, which a finger does not do, and the finger's press, which has no desktop form.

## Sub-features

- `unchanged-paste` Backspace after a pasted chip selects it and says so; a second Backspace removes it. Ctrl+Z right after a paste gives the text as words.
- `unchanged-send` a chip that was not pressed is sent as its text.
- `unchanged-quote` quoting a long answer makes a quote chip; a press selects it, it is not unfolded; Backspace removes it.
- `unchanged-mention` `@` opens the picker and Enter takes an option as a mention chip; Backspace takes the space after it, a second Backspace turns the chip back into words.
- `unchanged-drag` a mouse drag moves a chip after typed words, and the chip keeps its id.
- `unchanged-upload` a file attached through the file input becomes a chip and goes with the message.
- `unchanged-touch` a finger's press on a chip in the focused field starts no selection of the browser's own.
- `unchanged-layout` Attach and Send lie at the same pixels with the same labels, on a desktop and on a phone.

## How to get to it (user POV)

- The session's message field: paste a long text, press Backspace, press Ctrl+Z.
- Send a message, then press Quote under the agent's long answer.
- Type `@` and pick someone from the list.
- Drag a pasted chip with the mouse to another place in the field.
- Tap a chip with a finger while the field has the focus.
- Attach a file with Attach files.
- Look at the row of controls under the field.

## Driving it with the browser tier

Preconditions:

- `npm run test:browser -- --doctor` reports `ready`.
- Nothing else: each case opens its own empty session, twice, once without the plugin and once with it.

- **Backspace and undo.** Run `npm run test:browser -- --case unchanged-paste`. The case pastes 300 lines, presses Backspace twice, then pastes again and presses Ctrl+Z. Observed, the same in both runs: after the first Backspace the chip is there, the field has `data-chip-armed`, and the live region says `300 lines, pasted text, selected. Press Backspace to remove it`; after the second the chip is gone and the live region says `Removed 300 lines`; after the undo the draft is the text as words. Screenshots `1-chip.png`, `2-selected.png`.
- **Send a chip.** Run `npm run test:browser -- --case unchanged-send`. The case pastes 300 lines and clicks Send. Observed, the same in both runs: the message in the conversation and the entry in the session's store are the pasted text. Screenshots `1-chip.png`, `2-sent.png`.
- **Quote.** Run `npm run test:browser -- --case unchanged-quote`. The case sends `hello`, waits for a 12-line answer, clicks Quote, presses the quote chip, then presses Backspace. Observed, the same in both runs: a chip of kind `quote`; after the press the chip is still there and the field has `data-chip-armed`; after Backspace it is gone. Screenshots `1-quote.png`, `2-selected.png`.
- **Mention.** Run `npm run test:browser -- --case unchanged-mention`. The case types `@`, takes the picker's first option with Enter, then presses Backspace twice. Observed, the same in both runs: a chip of kind `mention`; after the first Backspace the draft is the chip alone; after the second the field holds the mention as words and no chip. Screenshot `1-mention.png`.
- **Drag.** Run `npm run test:browser -- --case unchanged-drag`. The case pastes 12 lines, types ` tail-text`, and drags the chip to the end of those words with the mouse. Observed, the same in both runs: the draft goes from `[chip, " tail-text"]` to `[" tail-text", chip]`, the chip's id unchanged. Screenshots `1-before.png`, `2-after.png`.
- **Upload.** Run `npm run test:browser -- --case unchanged-upload`. The case attaches a text file through the field's file input and clicks Send. Observed, the same in both runs: a chip of kind `upload`, then the message in the conversation and in the store. Screenshots `1-attached.png`, `2-sent.png`.
- **Touch.** Run `npm run test:browser -- --case unchanged-touch`. The case pastes 12 lines, focuses the field, and presses the chip with a finger for 300 ms. Observed, the same in both runs: the browser started no selection of its own (`selectstart` count 0). The chip itself differs by design: without the plugin the press selects it, with the plugin it unfolds. Screenshot `1-pressed.png`.
- **Layout.** Run `npm run test:browser -- --case unchanged-layout`. The case reads where Attach and Send lie and the labels of the row's buttons. Observed, the same in both runs and in both looks: the same boxes and the same labels. Screenshot `1-controls.png`.
- **Proof.** Each case writes `cases/<id>-<look>-off.json` for the run without the plugin and `cases/<id>-<look>.json` for the run with it, with the same steps in both.

## Gotchas

- The comparison holds ids and texts out, since two runs make different ones. It compares kinds, labels, lengths, and the page's own texts.
- The picker's first option is the session's agent (`pi`), and the picker puts a space after the chip it inserts. One Backspace takes that space.
- A quote chip needs a long answer. An answer of 200 characters and 3 lines or less is quoted as Markdown text in the field.
- A chip that is selected goes with one Backspace. A chip that was not pressed takes two.
- The upload goes through the page's file input, with a file in the run's temporary directory. It does not open the system file picker.
- The layout is read after the Attach button is in the page. With the plugin in, the composer's parts arrive one render later than the field.
- A phone's field takes no focus by itself. A case that types before anything else focuses the field first, as a tap on it does.
