# A large pasted block

A pasted block of 4,000 lines (about 400 KB) unfolds, takes a keystroke and takes its undo back, each within a moment.

## Sub-features

- `large-unfold` paste a 4,000-line text, press the chip, type a letter, press Ctrl+Z twice. The text is words after the press, the letter is in it after typing, and the chip is back with its text after the two undos. The time each step took is recorded.

## How to get to it (user POV)

- Paste a long log into the session's message field. It becomes a chip, `Pasted › 4000 lines`.
- Press the chip, type, press Ctrl+Z.

## Driving it with the browser tier

Preconditions:

- `npm run test:browser -- --doctor` reports `ready`.
- Nothing else: each case opens its own empty session with the plugin in.

- **Paste, press, type, undo.** Run `npm run test:browser -- --case large-unfold`. The case pastes 4,000 lines of about 105 characters, presses the chip, types `x`, then presses Ctrl+Z twice. Observed: a chip of kind `paste` showing `4000 lines`; the draft as one segment of 418,892 characters after the press; the draft as that text plus `x` after typing; the text alone after the first undo; the chip with the same text after the second. Screenshots `1-chip.png`, `2-unfolded.png`.
- **Time.** The case records, in `$PI_ROAM_VERIFY_DIR/cases/large-unfold-<look>.json`, the milliseconds from each step to what it changed. Measured on 2026-12-25 on the machine this was written on: paste 78 to 85, press 81 to 100 on a desktop and about 400 on a phone (the finger rests 300 ms), type 88 to 99, undo the letter 113 to 141, undo the unfold 13 to 21. The case fails when a step takes 5 seconds or more.
- **Proof.** The `timings` in that file, beside the draft's shape at each step.

## Gotchas

- The 5-second ceiling is far above the measured times. It catches a step that grows with the square of the text, not a slow machine.
- The field shows 10 lines of a 4,000-line text, and typing in it is slower than in a small text. The measurements in [`docs/design.md`](../../design.md) put a keystroke at 10 ms for 26 KB, 22 ms for 104 KB and 62 ms for 348 KB, against 11 to 12 ms in a panel editor.
- The phone look runs on this machine's CPU. A real phone was not measured.
- The case does not send the large text. A send of 400 KB was not part of what was verified.
