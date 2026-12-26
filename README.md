# Paste editor

`joshua.paste-editor`, a Pi Roam page plugin with one function. A press on a pasted block in a session's message field replaces the block with its text, in place. The text then stays as words in the field, where you edit it and send it.

Pi Roam turns a paste of more than 10 lines into a block, `Pasted › N lines` (`已粘贴 › N 行` in Chinese), so that the field keeps its height. This plugin puts the text one press away.

The repository root is the plugin package, Pi Roam's flat layout for a repository that holds one plugin.

## Install

With the Pi running, from the repository root:

```sh
pi-roam plugin install "$PWD" --yes
```

`pi-roam plugin off joshua.paste-editor` turns it off, and `pi-roam plugin on joshua.paste-editor` turns it on again.

The plugin is built and tested against Pi Roam 1.11.0.

## Use

1. Paste a text of more than 10 lines into the message field. It becomes a block.
2. Press the block. Its text takes the block's place, and the caret goes to the end of the text.
3. Edit the text, or send it as it is. The text never folds back into a block.

One undo (Ctrl+Z, Cmd+Z) takes the unfold back to the same block.

## What the plugin changes

- A press on a pasted block unfolds it. Without the plugin, a press selects the block, and Backspace then removes it.
- Every other block behaves as before. A press on a quoted answer still selects it. A pasted block that was not pressed still takes two Backspaces to remove.
- A mouse can still drag a block to another place in the field.
- A block's text is sent as the composer sends a block: as it is. Unfolded, the text is sent as the composer sends words. Right after a quoted answer, the composer trims the leading whitespace of words, so an unfolded text loses that whitespace there.

## Limits

- **Keyboard.** There is no keyboard entry to the unfold. The block is not focusable, and the plugin adds no button and no key. The composer's own Ctrl+Z right after a paste gives the text as words.
- **Screen readers.** After an unfold, the field announces `Removed N lines`. The composer says that whenever a block leaves the field, in the page's language. The text is in the field as words. No screen reader was used to check this.
- **Field height.** The field shows 10 lines of the text. The measurements in [`docs/design.md`](docs/design.md) put it at 8 lines with a phone's keyboard simulated.
- **Large texts.** Typing in an unfolded text is slower the larger it is. The measurements in [`docs/design.md`](docs/design.md) put a keystroke at 10 ms for 26 KB, 22 ms for 104 KB and 62 ms for 348 KB on a desktop.
- **Phones.** A tap unfolds the block. A long press unfolds it on release in headless Chromium. No real phone was used.
- **Pi Roam versions.** The plugin reads the built-in block's shape (`{ kind: "paste", id, label, text }`) and the block's markers in the page (`data-chip-id`, `data-chip-kind`, `data-composer`). A Pi Roam release that changes them may stop the unfold.

## Develop

Needs Node 26.15.1 or newer. The browser tier also needs Chromium and at least 2 GB of available memory.

```sh
npm install --ignore-scripts
npm run fix
npm run verify
```

`npm run fix` runs Biome's formatter, safe lint fixes and import sorting in one pass. `npm run check` verifies types, lint, formatting and the plugin manifest; `npm run verify` adds the tests.

| Path | What it holds |
| --- | --- |
| `plugin.ts` | The plugin's name |
| `web.tsx` | The page facet: the press and the unfold |
| `paste.ts` | Which chips are pastes, and where each sits in the field's value |
| `test/paste.test.ts` | Tests of `paste.ts` |
| `test/paste-editor.test.tsx` | Page tests of the unfold on the real composer |
| `test/browser/` | The browser tier |
| `docs/design.md` | The built-in composer's behavior, measurements and design tradeoffs |
| `docs/verification/` | What each browser case proves, and how to run it |

## Verify

`npm run verify` runs four checks in order and stops at the first that fails.

| Command | What it proves |
| --- | --- |
| `npm run check` | TypeScript, Biome lint and format check, `pi-roam plugin check` |
| `npm test` | `paste.ts`: which chips are pastes, where each sits |
| `npm run test:page` | The unfold on the real composer component, in jsdom |
| `npm run test:browser` | The real page in headless Chromium: a real paste, a real press, keys, Send |

`npm run test:browser` runs Pi Roam's real server and drives its page in headless Chromium (`CHROMIUM_BIN`, or `/usr/bin/chromium`). Add `-- --doctor` to see what it needs, `-- --list` to see its cases, and `-- --case <id>` to run one.

Each run writes its evidence outside the repository, under `<tmpdir>/pi-roam-paste-evidence/verify/<run>/` (for example `/tmp/pi-roam-paste-evidence/verify/...`), because a Pi that has the plugin's folder installed watches every file in it. The path is printed at the start and end of the run.

The map of what each browser case proves is in [`docs/verification/`](docs/verification/README.md).

## License

Licensed under the MIT + No Capture License (MITNC-1.1), a source-available license (not OSI open source). The full text is in [`LICENSE`](LICENSE), with SPDX identifier `LicenseRef-MITNC-1.1`. See <https://mitnoclaude.org/blog/mitnc-1-1/> for what the license changed from 1.0.
