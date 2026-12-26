# Paste editor

`joshua.paste-editor` is a Pi Roam page plugin that replaces a pasted block with editable text when you click it.

![Clicking a pasted block unfolds its text](docs/demo.gif)

1. Paste more than 10 lines into the message field; Pi Roam turns it into a block.
2. Click the block to replace it with its text in place.
3. Edit or send the text as usual; one undo restores the block.

**Tip:** keyboard users can unfold without clicking the block. Once the paste has become a block, press `Ctrl+Z` (or `Cmd+Z`); Pi Roam undoes the block creation and leaves the pasted text directly in the field.

## Install

With Pi Roam running, from the repository root:

```sh
pi-roam plugin install "$PWD" --yes
```

Use `pi-roam plugin off joshua.paste-editor` and `pi-roam plugin on joshua.paste-editor` to toggle it. Built and tested against Pi Roam 1.11.0.

## Development

Built with Pi Roam's plugin layout, TypeScript, Biome and Node's test runner. See [`package.json`](package.json) and [`docs/verification/`](docs/verification/README.md).

## License

Licensed under the MIT + No Capture License (MITNC-1.1), a source-available license (not OSI open source). See [`LICENSE`](LICENSE). SPDX identifier: `LicenseRef-MITNC-1.1`.
