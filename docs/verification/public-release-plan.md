# Test and release plan for Paste editor

Every pull request should prove that a user can load the distributed plugin, unfold one paste, edit it and send exactly what they see. A protected version tag should produce a GitHub Release with the exact archive that passed those checks. The [Pi Roam Directory submission rules](https://github.com/exomoon0/pi-roam-directory#submit-a-plugin) accept Git, npm or a documented folder. npm publication can follow independently.

## Delivery order

Implementation status:

| Stage | Status |
| --- | --- |
| CI | Workflow and Dependabot files written and locally linted. Repository rules and a hosted run wait for the public repository. |
| CASES | Implemented. All 34 browser results pass from the packed archive in both desktop and phone looks. |
| PACK | Implemented. Missing `paste.ts` from the package fails before a browser case starts. A fresh Pi installs, disables, enables and removes the extracted archive. |
| GIT | Public repository URL and metadata wait for the owner. Folder installation remains in the README. |
| RELEASE | Workflow written and locally linted. Version checks reject prerelease and mismatched tags. A hosted tag rehearsal waits for the public repository. |
| DIRECTORY | Not submitted. |
| NPM | Package allowlist is ready. Publisher configuration and publication are deferred. |

The original delivery order and checks follow. The [current verification guide](README.md) describes the implemented local checks and workflows.

| ID | Start from | Change | Files in scope |
| --- | --- | --- | --- |
| CI | `main` | Require the existing suite on GitHub | `.github/workflows/ci.yml`, `.github/dependabot.yml`, `docs/verification/README.md` |
| CASES | CI | Cover the two missing editing journeys | `test/paste.test.ts`, `test/browser/{unfold,draft-and-send}.test.ts`, corresponding `docs/verification/features/*.md` |
| PACK | CI, independent of CASES | Run the browser suite against the packed plugin | `package.json`, `test/browser/{run.mjs,harness.ts}`, `docs/verification/README.md` |
| GIT | CASES and PACK | Document and verify a public Git install | `README.md`, `package.json`, `package-lock.json`, `CHANGELOG.md` if needed |
| RELEASE | GIT | Verify a protected tag and attach its tested archive to a GitHub Release | `.github/workflows/{ci,release}.yml`, `docs/verification/README.md` |
| DIRECTORY | RELEASE | Submit one catalog entry in the directory repository | `data/plugins.json`, generated `README.md` and category page |
| NPM | RELEASE, independent of DIRECTORY | Optional npm distribution from the same archive | Package metadata, lockfile, `README.md`, release notes and `.github/workflows/release.yml` |

Merge CI first. CASES and PACK can proceed in parallel. Run both together before GIT so the new cases exercise the package. Keep `web.tsx` and `paste.ts` unchanged. Review any change to user interaction separately. The owner approves making the repository public, creating a release tag, posting the directory PR and publishing a package. Waiting for a release before submitting to the directory is our choice. It gives reviewers a stable install reference.

## Workflow design

Use two workflows. `ci.yml` owns verification. `release.yml` calls it on the tagged commit using [a local reusable workflow](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows). A tag run builds and tests its own archive. It never fetches the latest successful PR artifact. Pass the resulting artifact ID to the release jobs in that same run.

| Task | Use | Configuration |
| --- | --- | --- |
| Check out the triggering revision | [actions/checkout](https://github.com/actions/checkout) | `persist-credentials: false` in the verification job only |
| Provide Node and cache npm downloads | [actions/setup-node](https://github.com/actions/setup-node) | Pin Node `26.15.1`. Use `cache: npm` with `package-lock.json` for normal CI. Disable caching for releases. |
| Provide a reproducible browser | [browser-actions/setup-chrome](https://github.com/browser-actions/setup-chrome) | Pin a tested Chrome for Testing version. Set `CHROMIUM_BIN` from `steps.chrome.outputs.chrome-path`. The driver uses CDP directly. |
| Save results | [actions/upload-artifact](https://github.com/actions/upload-artifact) | Separate failure evidence from the successful tag's single `.tgz`. Set `if-no-files-found: error` for the package. |
| Transfer the verified package | [actions/download-artifact](https://github.com/actions/download-artifact) | Select `artifact-ids` from the verification job output. Fail on digest mismatch. |
| Publish the GitHub Release | [ncipollo/release-action](https://github.com/ncipollo/release-action) | Generate notes, upload the archive to a draft, then publish. |
| Maintain action pins | [Dependabot](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/keeping-your-actions-up-to-date-with-dependabot) | Weekly `github-actions` updates against `/`. Review full commit SHA changes. |

Use native Actions triggers, permissions, concurrency and environments. Keep `run` steps for npm commands and the small version check specific to this plugin. Keep packing, package contents and browser assertions in the repository's existing test entry point so local checks have the same behavior. Avoid custom download, caching, GitHub API, changelog parsing and release scripts.

## Test boundaries

Keep `node:test`, the Pi Roam testing APIs and Chromium. A second browser driver would repeat server setup, sign-in, clipboard handling and evidence capture.

- Keep both pure tests. The nontrivial rule in `paste.ts` is that a chip occupies one offset and a string occupies its UTF-16 length. Add one mixed value, `["😀", quote, pasteA, "e\u0301", pasteB]`. Expect paste offsets 3 and 6. A code-point counter or an offset based on the paste's text length must fail.
- Keep the nine jsdom cases for fast feedback on the real composer. They cover editing and sending, placement, targeting, undo, quote selection and built-in deletion. Put synthetic draft states here. Avoid duplicating every browser case or mocking `Composer.useActions`.
- Use the browser for event ordering, focus, selection, drag, clipboard, a page reload and message delivery. Use a fresh session for each case and for each side of a comparison. The model replies from a script. Compare the visible message and the session store to an expected string built from the original input. The store proves what was submitted even when rendering changes whitespace.
- Test source installation separately. Loading a plugin in a test server proves its page behavior. A fresh CLI install also exercises discovery, source selection and rollout.

## Browser inventory at `c5c2527`

`npm run test:browser -- --list` lists scenario IDs. The baseline has 14 scenarios in both looks, one mouse-only and one touch-only. That gives 30 results. Each `unchanged-*` result runs the steps twice, first without the plugin and then with it. Count the pair once. Every run must finish without browser or server errors.

| Case | Look | What would catch a regression | Remaining risk or action |
| --- | --- | --- | --- |
| `unfold-press` | Both | Press 300 lines. Verify exact draft, focus, end caret, removal announcement, no armed chip and typing at the caret. | Also verify an initially blurred field in CASES. |
| `unfold-in-place` | Both | Words on either side survive the replacement in order. | Type before the suffix in CASES. |
| `unfold-one-of-two` | Both | Press the second. The first keeps its ID and the second becomes its text. | Exercise the reverse order and send in CASES. |
| `unfold-stays` | Both | Blur after unfolding. The draft stays text without a chip. | Keep separate from pressing after blur. |
| `unfold-undo` | Both | One undo restores the same ID and exact text. | On a host upgrade, also try redo and a second unfold. |
| `draft-reload` | Both | Reload after unfolding. The draft contains the original text and the field shows words. | Reload before unfolding in CASES. |
| `send-unfolded` | Both | Append text and send. The page and store each contain one exact message, the draft clears and the agent replies. | Include an untouched chip in CASES. |
| `large-unfold` | Both | Paste 4,000 lines, unfold, type and undo twice. Check the full text and each step's ceiling. | Measures editing, not a large send. |
| `unchanged-paste` | Both | Compare label, selection, announcements, two Backspaces and undo immediately after a fresh paste. | The page test checks exact undo text. This shortcut belongs to Pi Roam. |
| `unchanged-send` | Both | Send a folded chip. Both page and store must match the input in each run. | Keep as the control for editing before send. |
| `unchanged-quote` | Both | Pressing a quote selects it. Backspace removes it. | A non-paste control for click handling. |
| `unchanged-mention` | Both | Choose a mention, remove the space and revert the mention to words. | Does not exercise pressing a mention. Check that on host upgrades. |
| `unchanged-drag` | Desktop | Drag past trailing text. Keep the same chip ID at the new position. | On event changes, press it at its new position and check the exact text. |
| `unchanged-upload` | Both | Compare attached chip labels, sent lengths and final draft. | Equal lengths alone can hide wrong content. Compare stable attachment metadata when changing this case. |
| `unchanged-touch` | Phone | Press with focus. Only the enabled plugin unfolds. Compare browser selection starts. | Require zero starts on both sides when updating the assertion. |
| `unchanged-layout` | Both | Compare button labels and the Attach and Send rectangles. | The comparison covers controls, not the whole page. |

## Acceptance checks

For every plugin PR, run `npm run verify` from a clean install. Require the pure and page tests, the full browser inventory and `large-unfold` in both looks. Use the existing [large paste baseline](features/large-paste.md) and record the base commit's timings on the same runner before changing a limit. Fail at **5,000 ms or more for any step**. The phone press includes a deliberate 300 ms hold. This is a hang and regression check, not a phone performance estimate. Keep those checks on the exact plugin revision used for DIRECTORY and NPM.

### CI

- [ ] Start from `main`. Create a single required `verify` job on `pull_request` and pushes to `main`. Add `workflow_call` for RELEASE. Use GitHub-hosted `ubuntu-24.04`, `contents: read`, no persisted checkout credentials and no secrets. Pin actions to reviewed commits. Cancel superseded runs only on the same PR. Set a 15-minute job limit.
- [x] Use the actions above and `npm ci --ignore-scripts`. Run `npm run test:browser -- --doctor`, then `npm run verify` once. Set `TMPDIR=/tmp` and record the resolved versions. No API key or pre-existing Pi is needed.
- [x] Require the full run, including both `unfold-press` results and both large cases. Check the named results in `run.json` against the inventory at rollout. Reject skips, cancellations, duplicate results and zero tests. Use the runner's named results, not the raw Node file count. Keep both looks in one job and avoid automatic retries.
- [x] Check the inventory again after adding cases. The current `--list` scanner recognizes literal, double-quoted IDs in `journey` and `comparison` calls. A case with a single-quoted ID can run by file and disappear from the list. Keep the IDs selectable by `--case`.
- [ ] On failure, retain the current run's `run.json`, `run.log`, synthetic case records and screenshots for three days. Select only that run under `/tmp/pi-roam-paste-evidence/verify/`. Exclude instance directories, browser profiles, owner links and environment dumps. Check that a deliberate failed assertion fails the job and leaves usable evidence. Restore the assertion and require a green run.

### CASES

- [x] After CI, add the mixed-offset assertion above. Use the existing `journey` helper and update the [unfold](features/unfold.md) and [draft and send](features/draft-and-send.md) recipes.
- [x] `unfold-boundary` in both looks. Paste ten lines containing CJK text, emoji and a combining mark. Expect plain words. Paste ten more lines with tabs, leading spaces and a final newline. Expect an eleven-line chip. Type a suffix, blur, press the chip and type `x`. Require focus and the exact prefix, original whitespace, `x` and suffix in order.
- [x] `send-mixed` in both looks. Paste two distinct eleven-line blocks and reload while both are folded. Press the first and type `x`. The second retains its ID and text. Send once. Require exactly `first + "x" + second` on screen and in storage, with an empty draft after send.
- [x] Run both cases individually, then require 34 named browser results including both large cases.
- [ ] Keep further combinations risk-based. When changing event handlers, try a rapid repeated press, a cancelled touch, a drag followed by a click and switching sessions with distinct drafts. Require one edit per completed press, no edit on cancellation and no cross-session changes. Check actual mobile keyboards, IME composition, pen, macOS undo and screen-reader speech on the relevant devices before claiming support.

### PACK

- [x] After CI, allowlist `plugin.json`, `plugin.ts`, `web.tsx`, `paste.ts` and `CHANGELOG.md` in `package.json` under `files`. npm includes `package.json`, `README.md` and `LICENSE`. Require precisely those eight files and matching manifest and package versions. Include the changelog for Pi Roam's update view.
- [ ] Use public URLs for the README demo and development links once the GitHub URL is known.
- [x] Have `test/browser/run.mjs` create one archive per run with `npm pack --ignore-scripts --pack-destination <runDir>/package`. Use the existing evidence directory so the archive survives temporary server cleanup. Extract outside the checkout into the run's temporary directory. Pass one absolute package path to the test processes. Keep `--doctor` and `--list` read-only.
- [x] In `test/browser/harness.ts`, give `openPage` the test model provider and the extracted plugin folder. Omit the folder in the disabled control. Delete the repository copy filter and `stagePlugin` once the direct path passes. Fail if the package is missing. Keep local runs and CI on this same path.
- [x] Run the complete suite. In a disposable copy, omit `paste.ts` and confirm `unfold-press` fails. Restore it and rerun. Confirm the disabled control and both large cases still pass. Check one separate real CLI install from the extracted folder, then `plugin list`, `off`, `on` and `remove` in a disposable Pi.

### GIT

- [ ] After CASES and PACK, review the history, demo and generated output for private material before making the repository public. Confirm the public owner and URL. Keep the `MITNC-1.1` source-available notice and full license. Link the demo, verification guide and repository from the public metadata.
- [ ] Verify the release revision and large cases in Actions. In a fresh Pi, test `pi-roam plugin install git:github.com/<owner>/pi-roam-paste --yes`. Require `joshua.paste-editor` at the expected version and enabled. Paste eleven lines, press, edit and send. Turn it off and verify normal chip selection. Turn it back on and verify unfold. Remove the source and stop the disposable Pi.
- [ ] Publish the verified Git command as the primary install method. Retain folder installation for development. Document the tested Pi Roam version and the plugin's reliance on composer markers. Recheck the suite before widening compatibility claims.

### RELEASE

- [ ] After GIT, protect `v*` tags against unauthorized creation, changes and deletion. The maintainer reviews the release commit on `main`, including both manifests, the lockfile and `CHANGELOG.md`, then pushes a stable tag such as `v1.0.0`. Configure `release.yml` for tag pushes only. Serialize by tag and keep an active release running.
- [ ] Call `./.github/workflows/ci.yml` with read-only permissions. Check that the tag is exactly `v` plus the stable `MAJOR.MINOR.PATCH` in both `package.json` and `plugin.json`. Fail before publication on mismatches, prereleases or failed checks. Run the entire suite on the tag, including both large cases.
- [ ] Only on tag success, upload the one tested tarball under `<runDir>/package/` and expose `artifact-id` as a reusable workflow output. Use an artifact name unique to the run attempt. Download by ID into an empty directory in the release job. Give only that job `contents: write`. It needs neither a checkout nor an npm install.
- [ ] Use `ncipollo/release-action` with the triggering tag, `generateReleaseNotes: true`, `immutableCreate: true`, `artifactErrorsFailBuild: true` and `allowUpdates: false`. Link the versioned Git install command in the release body. Keep `CHANGELOG.md` for Pi Roam's update view. Enable immutable releases in the repository settings to lock published assets.
- [ ] Rehearse in a disposable repository before the first public tag. A bad version or missing archive must leave no published release. A valid tag must yield one release with a byte-identical `.tgz`. Retry only failed jobs. If an upload left a draft, verify the tag and asset before resuming it manually. Never replace a published asset on retry.
- [ ] Install `git:github.com/<owner>/pi-roam-paste@v<version>` into a clean Pi and repeat the GIT editing and toggle checks. Use the verified command for the directory.

### DIRECTORY

- [ ] After RELEASE, verify the public manifest, links, tagged install command and release checks. Follow the [directory PR template](https://github.com/exomoon0/pi-roam-directory/blob/main/.github/PULL_REQUEST_TEMPLATE.md). Use `joshua.paste-editor`, title `Paste editor`, scope `pi-roam`, and category `UI Layout, Input & Accessibility` alongside other composer input plugins.
- [ ] Suggested description: "Click or tap a pasted block to edit its text in place. Undo restores the block." Include the tested Pi Roam version, source-available license, author profile, demo and verification source. The plugin requires no additional service or account.
- [ ] In the directory fork, insert one row alphabetically in `data/plugins.json` using its existing schema. Run `python3 scripts/render_docs.py`. Check the generated row and links. Run the renderer again and expect an identical diff. Submit the JSON and generated docs together with owner approval.

### NPM, optional

- [ ] After RELEASE, choose a package name under the publisher's control. Keep `joshua.paste-editor` as the plugin ID. Retain Pi Roam as a peer and pinned development dependency. Ship TypeScript source and use the host's React and Elanor. Align the package, lockfile, plugin manifest, changelog and release tag.
- [ ] Add an optional job to `release.yml` after the GitHub Release succeeds. Require approval through the `npm` environment. Download the same verified artifact ID. Use `actions/setup-node` with the npm registry and caching disabled, then `npm publish <tarball> --access public --ignore-scripts`. Use the npm CLI's built-in OIDC support. Configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) for the exact repository, `release.yml` and environment. Grant `id-token: write` only to this job. Keep long-lived npm tokens out of CI.
- [ ] Before enabling automated publication, verify publisher access and review `npm publish <tarball> --dry-run --access public`. If the first version needs a manual publish, use the approved GitHub Release asset. On an interrupted publish, compare `npm view <package>@<version> dist.integrity` with the tested package's npm integrity. Matching bytes mean success. Stop on a conflict. Retry only the npm job if the version is absent.
- [ ] After publication, compare registry integrity with the tested archive. In a separate clean Pi, verify `pi-roam plugin install npm:<package>@<version> --yes` and repeat the Git editing and toggle checks. Only then advertise npm installation.
