# Paste editor verification map

This directory is the maintained source for verifying what a person sees of the paste editor plugin (`joshua.paste-editor`, at the repository root): a press on a long pasted block in a session's message field replaces the block with its text, as the field's own words. Read the index before driving the app, then use the matching feature file as the recipe.

The harness is the browser tier of this repository (`npm run test:browser`). Its cases are named `<id> [<look>]`; a feature file names the ids and says what each one does as a person would.

## Baseline preconditions

- Every case starts from an empty session: a new Pi Roam server on a fresh data directory, a new session with an empty draft, a new browser context. Nothing carries from one case to the next.
- Each run packs and extracts the plugin first. A case loads the extracted package into its fresh server; a comparison case runs the same steps once without the plugin and once with it.
- The session's agent is the test model provider. It answers `ok`, or the lines a recipe says.
- Two looks: desktop (1280x900, mouse) and phone (390x844, touch). A case runs in both unless its file says otherwise.
- Run `npm run test:browser -- --doctor` and require `ready`.

## Driving conventions

- Run commands from the repository root.
- Treat every command as literal. Keep ids and flags unchanged.
- The harness uses the page's own handles: the message field `[data-message]`, a chip `[data-chip-id]`, Send `[data-composer-send]`, an answer's Quote `[data-transcript-quote]`. It never uses coordinates.
- Restore nothing: each case owns its server and page and closes both.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen. Each case records its steps in `$PI_ROAM_VERIFY_DIR/cases/<id>-<look>.json` and screenshots at the steps its recipe names. `$PI_ROAM_VERIFY_DIR` is the run's evidence directory, printed by the runner.
- Mutation proof includes a second view where one exists: the draft the page stored, and the message the session's store holds, beside what the page shows.
- Report an unreachable path with the attempted command and the unmet precondition.
- Do not report a skipped entry point as verified through a different path. The unfold has no keyboard entry point; say so rather than proving it through the mouse.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order.

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with the browser tier` starts with `Preconditions:` and uses labeled bullets that pair each user action with an exact command and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

Keep implementation details out of the map. Name only user paths, stable handles, required state, commands, and observable proof.

## Features

- [Unfold a pasted block](./unfold.md) covers the press on a chip, in place, among other chips, after losing the focus, at the ten-line boundary, and its undo.
- [Draft and sent message](./draft-and-send.md) covers what a reload restores, what Send commits, and editing one of two folded blocks.
- [The composer around a paste](./composer-unchanged.md) covers the built-in behaviors that must show the same with the plugin as without it.
- [A large pasted block](./large-paste.md) covers a 4,000-line paste and the time each step takes.
