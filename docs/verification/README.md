# Verify the paste editor

This repository holds `joshua.paste-editor`, a Pi Roam page plugin at its root: a press on a long pasted block in a session's message field replaces the block with its text, as the field's own words. What a person touches is the session page's composer in a browser.

Four tiers, cheapest first. Run them from the repository root:

| Tier | Command | What it proves | Time |
| --- | --- | --- | --- |
| static | `npm run check` | TypeScript, Biome lint and format check, `pi-roam plugin check` | under a second |
| pure | `npm test` | `paste.ts`: which chips are pastes, where each sits | under a second |
| page stand-ins | `npm run test:page` | the unfold on the real composer component, in jsdom | about 2 s |
| browser | `npm run test:browser` | the real page in Chromium: real paste, press, keys, Send | about 2 min |

`npm run verify` runs all four in order and stops at the first that fails. The first three are the gate every change passes; the browser tier proves behavior.

`npm run fix` runs Biome's formatter, safe lint fixes and import sorting in one pass.

## Launch

There is no server to keep alive. Each run builds one archive with `npm pack --ignore-scripts --json` and checks that it holds exactly eight files and that `package.json` and `plugin.json` have the same version. It extracts that archive outside the repository in the run's temporary directory. Each case then starts Pi Roam's real server in its own process, on a fresh data directory in a temporary root, gives it the extracted package folder, makes a session whose agent answers with a scripted sentence, and opens the session page in headless Chromium, signed in as the machine's owner. A case is ready when the message field and its Attach button are in the page, about three seconds after it starts. A full run of 34 results, one after another, takes about two minutes on the machine this was written on.

The tests load the packed plugin directly, so a file missing from the npm allowlist fails the browser tier. The archive has no `node_modules`, avoiding Pi Roam's refusal to load a plugin folder that contains the server's built-ins.

Each case closes its page and its server when it ends, however it ends. The run closes whatever its cases left when its last case ends. Nothing is left listening on a port.

## Doctor

`npm run test:browser -- --doctor` reads only. It prints Node, the pi-roam version in `node_modules`, npm, Chromium, free memory, the temporary directory and the number of runs on record, then `ready` (exit 0) or one `problem:` line each (exit 1):

- Node older than 26.15.1.
- `node_modules/@earendil-works/pi-roam` missing: run `npm install --ignore-scripts`.
- `npm` missing: run the tier with Node.js 26.15.1 or newer.
- No Chromium at `CHROMIUM_BIN` or `/usr/bin/chromium`: set `CHROMIUM_BIN`.
- Less than 2 GB of memory available.
- A temporary directory path too long for Chromium's socket (over 46 characters): set `TMPDIR` to a shorter directory.
- An interrupted run still there: clean it (see Cleanup).

Run the doctor before the first drive of a work session, and whenever a run fails before its first case or does something surprising.

## Drive

The browser tier's cases are the harness. A case is named `<id> [<look>]`, where the look is `desktop` or `phone`. `features/` is the maintained list of what each case does as a person would and what proves it.

- Everything: `npm run test:browser`
- One feature: `npm run test:browser -- --case unfold` (every case whose id starts with `unfold`)
- One case: `npm run test:browser -- --case unfold-press --look phone`
- One file: `npm run test:browser -- --file composer-unchanged`
- The ids: `npm run test:browser -- --list`

Exit code: 0 when every selected case passed, 1 when a case failed or none ran, 2 for a bad argument, 130 when a signal stopped the run.

A failing case prints its assertion, expected against actual. A case that waits for something that never comes runs to its 120-second timeout; the log then names what it stopped waiting for, and the driver leaves a screenshot in `<run>/failures/`.

To verify something the map does not cover, add a case: `journey(id, run, looks)` in a `test/browser/*.test.ts` file, with the steps in `test/browser/harness.ts` (`paste`, `press`, `type`, `undo`, `backspace`, `send`, `reload`, `draft`, `chips`, `announcements`, `storedMessages`, and the rest). Run it with `--case`, then add it to the map.

## Evidence

Every run writes its evidence to `<tmpdir>/pi-roam-paste-evidence/verify/<run>/`, outside the repository. The runner passes the run's directory to its cases as `PI_ROAM_VERIFY_DIR`. A Pi that has the plugin's folder installed watches every file in it, so no evidence goes into the repository. A run's folder holds:

- `run.json`: the run's id, command, Node, pi-roam and Chromium versions, start and end, the packed archive's name, version, file list and integrity, and every case with `ok` and its milliseconds.
- `package/<name>-<version>.tgz`: the archive this run checked and loaded. A release uploads this file unchanged.
- `run.log`: what the run printed.
- `cases/<id>-<look>.json`: each case's steps and what the page showed, as plain values. A comparison case also writes `<id>-<look>-off.json` for its run without the plugin.
- `cases/<id>-<look>/<n>-<step>.png`: screenshots at the steps the case names.
- `failures/`: screenshots the driver took when a case timed out.

What counts as proof here:

- The cases take the real path: a clipboard paste with Ctrl+V, a mouse click or a 300 ms finger press, real key presses, the real Send button, a real reload.
- A state is read twice where a second view exists: the draft the page stored, and the message the session's store holds, beside what the page shows.
- The comparison cases hold ids and texts out, since two runs make different ones.
- The model is Pi Roam's test model provider, a provider at the boundary a real model sits behind.

## Cleanup

- A run that ends, passes, fails or is stopped by Ctrl-C or SIGTERM ends every process it started and removes its temporary directory. Its evidence and tested archive stay.
- A run whose runner was killed (SIGKILL, a tool timeout) leaves its processes and its temporary directory. The doctor names it. `npm run test:browser -- --clean` ends them and removes the temporary directory; `-- --clean --all` does so for every interrupted run, `-- --clean --run <id>` for one. The evidence of an interrupted run is kept.
- What `--clean` ends is what the run started: the processes that carry the run's id in their environment, and the Chromium processes on the run's own profile directory. Never kill by process name, and leave `/tmp/pi-roam-*` alone: other Pi Roam test runs on this machine use those.
- Evidence is never removed by a cleanup. Each run is about 2 MB; prune old run directories by hand.

## Helpers

These docs ship no script. Their commands are the repository's npm scripts: `test/browser/run.mjs` is the runner (run, doctor, list, clean) and `test/browser/harness.ts` the steps a case takes. Their invocation is in Drive and Cleanup above.

## CI and releases

`.github/workflows/ci.yml` runs on pull requests and pushes to `main`. It uses pinned Node.js and Chrome for Testing versions, installs with `npm ci --ignore-scripts`, runs the doctor and `npm run verify`, then checks `run.json` for 34 unique, passing named results including the required desktop and phone cases. On failure it keeps the browser evidence for three days. The same workflow is reusable: a release passes `release: true` and uploads its tested `.tgz` as an artifact. `.github/dependabot.yml` opens weekly updates for GitHub Actions.

`.github/workflows/release.yml` runs on tags named `vMAJOR.MINOR.PATCH`. It checks that the tag matches the stable version in `package.json`, `plugin.json` and `package-lock.json`, calls the CI workflow with no npm cache, downloads the tested artifact by ID and creates the GitHub Release with `ncipollo/release-action`. GitHub generates the release notes and the workflow adds the versioned Git install command. The archive is uploaded before the release is published; a published release is not updated. Protect `v*` tags and enable immutable releases in the repository settings. npm publication is not enabled in this workflow.

Before tagging, update the version in those three files and the matching `CHANGELOG.md` heading in one reviewed change on `main`. Push an annotated or lightweight tag that points at that commit, such as `git tag v1.0.0`. Keep the tag version and the three files equal.

## What the browser tier stands in for

These stay unverified by a run of this tier. Each line says how it was checked or how to check it.

- **A real Pi started by the `pi-roam` command, with the plugin installed from GitHub or npm.** The server runs in the test process and loads the extracted package folder. The CLI install, rollout, `plugin list`, `off`, `on` and `remove` checks are separate from this tier. Run them against each released revision.
- **The owner's sign-in link.** The page signs in with a token the sign-in plugin issues.
- **A real model.** The agent answers from a script.
- **The machine's device policy, the real home, other people's access.** The server uses a temporary root and no policy.
- **A phone's soft keyboard, a real phone, a screen reader.** The paste is a keyboard paste, the phone runs on this machine's CPU, and the live region is read as text.
- **Another Pi Roam version.** The tier tests the version in `node_modules`. To check a newer one, bump the devDependency there and run the tier again.
