# Unfold a pasted block

A press on a long pasted block in the session's message field replaces the block with its text, as the field's own words, where the block stood. The words are then edited in the field like any text.

## Sub-features

- `unfold-press` a mouse press (desktop) or a finger press (phone) unfolds the block: the chip is gone, the draft holds the words, the field has the focus with the caret at the end, nothing is selected, and the field says `Removed 300 lines`, which is what the composer says whenever a block leaves the field.
- `unfold-in-place` the words typed around the block stay around the unfolded text.
- `unfold-one-of-two` of two blocks, only the pressed one unfolds; the other keeps its id.
- `unfold-boundary` ten lines with CJK text, emoji and a combining mark stay words; ten lines with a tab, leading spaces and a final newline become an eleven-line chip whose exact text unfolds after the field loses focus.
- `unfold-stays` the text stays words after the field loses the focus.
- `unfold-undo` one Ctrl+Z takes the unfold back to the same chip, in both looks.

## How to get to it (user POV)

- Paste more than 10 lines into the session's message field. It becomes a chip, `Pasted › N lines`.
- Press the chip: click it with the mouse, or tap it with a finger.
- There is no keyboard entry point. The chip is not focusable and the plugin adds no button and no key. A keyboard user has the composer's own way: Ctrl+Z right after the paste gives the text as words.

## Driving it with the browser tier

Preconditions:

- `npm run test:browser -- --doctor` reports `ready`.
- Nothing else: each case opens its own empty session with the plugin in.

- **Paste a block.** Run `npm run test:browser -- --case unfold-press`. The case pastes 300 lines with a clipboard paste (Ctrl+V). Observed: one chip of kind `paste`, showing `300 lines`; the stored draft is one segment `{ kind: "paste", label: "300 lines", text }`; screenshot `1-chip.png`.
- **Press it.** The same case presses the chip: a mouse click on a desktop, a 300 ms finger press on a phone. Observed: no chip; the draft is `[<the text>]`; the field has the focus; the field has no `data-chip-armed`; the caret is a caret at the end of the text; a moment later the live region says `Removed 300 lines`, and never that the chip was selected; screenshot `2-unfolded.png`.
- **Type after it.** The same case types `x`. Observed: the draft is `[<the text>x]`, so the caret was where the text ends.
- **Around the block.** Run `npm run test:browser -- --case unfold-in-place`. The case types `before `, pastes 12 lines, types ` after`, then presses. Observed: the draft is one segment, `before <the text> after`.
- **One of two.** Run `npm run test:browser -- --case unfold-one-of-two`. The case pastes two blocks and presses the second. Observed: the draft is `[<first chip, same id>, <second text>]`.
- **Boundary text.** Run `npm run test:browser -- --case unfold-boundary`. The case pastes ten lines containing `中😀é`. Observed: no chip and the draft is the plain text. It then pastes ten more lines with leading spaces, a tab and a final newline. Observed: an `11 lines` chip whose stored text keeps every whitespace character and the final newline. The case types ` tail`, clicks or taps away so the field loses focus, presses the chip and types `x`. Observed: the field regains focus and the draft is `<the first text><the exact second text>x tail`; screenshots `1-chip.png`, `2-unfolded.png`.
- **Stays unfolded.** Run `npm run test:browser -- --case unfold-stays`. The case presses, then clicks or taps the transcript so the field loses the focus. Observed: the draft is still `[<the text>]`, no chip; screenshot `1-blurred.png`.
- **Undo.** Run `npm run test:browser -- --case unfold-undo`. The case presses, then presses Ctrl+Z once, in each look. Observed: the chip is back, with the same id and text; screenshot `1-chip-again.png`.
- **Proof.** Each case writes `$PI_ROAM_VERIFY_DIR/cases/unfold-*.json` and its screenshots. What the composer does around a paste without the plugin is in [The composer around a paste](./composer-unchanged.md).

## Gotchas

- A paste of 10 lines or fewer stays words. There is no chip to press. A final newline adds a line, so ten lines with a final newline become an eleven-line chip.
- A press on the chip is not a select. The plugin keeps the press from the composer, so a chip press never arms the chip, and a Backspace after the unfold deletes a character.
- The field's `Removed N lines` comes about 200 ms after the chip goes. A case that reads the live region at once sees nothing.
- On a phone the press is held for 300 ms on purpose. The composer's own selection of a pressed chip shows and is announced within that time, so a leak is caught.
- The chip has no accessible role. It is found by `[data-chip-id]` and `[data-chip-kind="paste"]`.
- A case that waits for the unfold and does not get it runs to its 120-second timeout, then the log names the wait (`stopped waiting for the chip to unfold`).
