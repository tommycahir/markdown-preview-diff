# Changelog

All notable changes to Markdown Preview Diff are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [0.3.0]: https://github.com/tommycahir/markdown-preview-diff/compare/v0.2.2...v0.3.0

### Added

- Word-level highlighting in matched table cells, including previous values in the table below.
- A preview minimap styled like VS Code's editor minimap: a miniature of the rendered text beside the scrollbar, change marks in its gutter, and a slider shown on hover. Click or drag it to scroll.

## [0.2.2] - 2026-12-14

### Added

- Marketplace links to the GitHub repository homepage and issue tracker.
- This changelog, shown on the Marketplace "Changelog" tab.
- Continuous integration and automated GitHub releases with the VSIX attached.

## [0.2.1] - 2026-12-14

### Added

- Extension icon.
- Screenshot of the highlighted preview in the README.
- Repository link and an AI disclaimer in the README.

## [0.2.0] - 2026-12-14

### Added

- Word-level highlights inside modified paragraphs, headings and list items: new words in green, old words in red and struck through.
- Usage guide (`USAGE.md`).

### Changed

- When words were only added, the *Before* version is no longer shown.
- Removed list items keep the bullet style of their surrounding list.

## [0.1.0] - 2026-12-14

### Added

- Change highlighting in VS Code's built-in Markdown preview, compared with the last Git commit:
  added blocks in green, modified blocks in amber with the previous version shown, and removed blocks struck through.
- Support for paragraphs, headings, list items, code blocks, block quotes and table rows, including unsaved edits.
- **Toggle Change Highlighting** and **Refresh Baseline** commands, and a toggle button in the preview title bar.
- Settings: `markdownPreviewDiff.enabled`, `markdownPreviewDiff.baseline` and `markdownPreviewDiff.showRemoved`.

[0.3.0]: https://github.com/tommycahir/markdown-preview-diff/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/tommycahir/markdown-preview-diff/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/tommycahir/markdown-preview-diff/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/tommycahir/markdown-preview-diff/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/tommycahir/markdown-preview-diff/releases/tag/v0.1.0
