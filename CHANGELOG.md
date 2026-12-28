# Changelog

## [1.0.1]

### Added

- Automated npm publishing from version tags through Trusted Publishing.

### Changed

- Simplified plugin and test documentation.
- Browser tests run against the working tree while release jobs pack the tested revision.

## [1.0.0]

### Added

- A press on a pasted block in a session's message field replaces the block with its text, in place, as one undo step. The text stays as words.
- Page tests of the unfold on the real composer.
- A browser tier that drives the real page in headless Chromium, with and without the plugin.

### Fixed

- A finger's press on a pasted block in the focused field no longer starts the browser's own selection of the block.

## [0.1.0]

### Added

- The prototype: the unfold and its tests. It was never released.
