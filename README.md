# Paste editor

`joshua.paste-editor` is a Pi Roam page plugin that replaces a pasted block with editable text when you click it.

![Clicking a pasted block unfolds its text](https://raw.githubusercontent.com/sujoshua/pi-roam-paste/main/docs/demo.gif)

1. Paste more than 10 lines into the message field; Pi Roam turns it into a block.
2. Click the block to replace it with its text in place.
3. Edit or send the text as usual; one undo restores the block.

**Tip:** keyboard users can unfold without clicking the block. Once the paste has become a block, press `Ctrl+Z` (or `Cmd+Z`); Pi Roam undoes the block creation and leaves the pasted text directly in the field.

## Install

With Pi Roam 1.11.0 or newer running:

```sh
pi-roam plugin install git:github.com/sujoshua/pi-roam-paste --yes
```

From a checkout instead, run `pi-roam plugin install "$PWD" --yes` in the repository root.

Use `pi-roam plugin off joshua.paste-editor` and `pi-roam plugin on joshua.paste-editor` to toggle it. Each [release](https://github.com/sujoshua/pi-roam-paste/releases) attaches the verified npm package archive.

## Development

Requires Node.js 26.15.1 or newer and Chromium. Install dependencies with `npm ci --ignore-scripts`, then run `npm run verify`. See [`package.json`](https://github.com/sujoshua/pi-roam-paste/blob/main/package.json) and the [verification guide](https://github.com/sujoshua/pi-roam-paste/blob/main/docs/verification/README.md).

## License

Licensed under the MIT + No Capture License (MITNC-1.1), a source-available license (not OSI open source). See [`LICENSE`](https://github.com/sujoshua/pi-roam-paste/blob/main/LICENSE). SPDX identifier: `LicenseRef-MITNC-1.1`.
