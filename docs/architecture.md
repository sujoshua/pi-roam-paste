# Architecture

`joshua.paste-editor` adds only one behavior: clicking or tapping a pasted-text chip replaces that chip with its text in place.

The plugin registers in Pi Roam's composer through `composerPart` in `web.tsx`. The `controls` slot is the most efficient integration point because the composer already exposes its value and edit actions. The plugin can therefore replace the chip as one normal composer edit and leave undo, drafts, and sending to Pi Roam.

The plugin is non-invasive and stateless. It does not patch the built-in editor, keep its own storage, or add server or worker code.
