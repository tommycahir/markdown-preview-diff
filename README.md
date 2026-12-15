# Markdown Preview Diff

Highlights what changed since the last Git commit directly in VS Code's built-in Markdown preview (**Open Preview to the Side**). The preview stays live, so you can edit on the left and watch the rendered changes on the right.

## Preview

![Illustrative VS Code preview showing changed words and blocks highlighted](media/preview-demo.png)

- **Added** blocks get a green bar.
- **Modified** blocks get an amber bar, with the previous version shown above them in red (labelled *Before*).
- **Changed words** inside modified paragraphs, headings and list items are marked: green in the new text, red and struck through in the *Before* version. When words were only added, the *Before* version is left out.
- **Changed table cells** get word highlights too, with previous values marked in the separate table below. Rows that cannot be paired reliably keep whole-row highlighting.
- Long previews show a minimap on the right, styled like the editor's: a miniature of the text with coloured gutter marks for changes, and a slider that appears on hover. Click or drag it to scroll; use `markdownPreviewDiff.minimap.enabled` to hide it.
- **Removed** blocks are shown in red, struck through (labelled *Removed*).
- Works for paragraphs, headings, list items, code blocks, block quotes and table rows.
- Unsaved edits are included. The highlighting moves to the new baseline when you commit.

## Usage

See the usage guide (`USAGE.md` in the repository) for installation, a worked example, settings and troubleshooting.

1. Open a Markdown file in a Git repository.
2. Run **Markdown: Open Preview to the Side** (`Ctrl+K V`).
3. Use the diff button in the preview's title bar, or **Markdown Preview Diff: Toggle Change Highlighting**, to turn it on or off.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `markdownPreviewDiff.enabled` | `true` | Highlight changes in the preview. |
| `markdownPreviewDiff.baseline` | `"HEAD"` | Git revision to compare against, such as `HEAD~1` or `main`. |
| `markdownPreviewDiff.showRemoved` | `true` | Show removed content and the previous version of changed blocks. |

**Markdown Preview Diff: Refresh Baseline** reloads the committed version if it gets out of date.

## How it works

The extension adds a markdown-it plugin to the built-in preview. When the preview renders a file, the plugin:

1. Diffs the current text against the file at the baseline revision, line by line (using the built-in Git extension).
2. Marks the rendered blocks whose source lines changed.
3. Renders the old lines and inserts them next to the blocks they belong to.

## Limitations

- Word-level marks cover paragraphs, headings, list items and matched table cells. Code blocks, unmatched table rows, and mostly rewritten paragraphs, headings and list items are highlighted as whole blocks.
- The first render can show no highlighting while the baseline loads. The preview refreshes on its own once it has loaded.
- It relies on `env.currentDocument`, which the built-in preview passes to markdown-it plugins but doesn't document, so a future VS Code release could break it.
- Files that aren't in a Git repository, or repositories with no commits, aren't highlighted.
- It can also add highlighting inside VS Code's own rendered Markdown diff view (**Reopen Editor With… > Markdown Preview** on a diff). Turn it off with the toggle if that's distracting.

## AI disclaimer

This extension was built with the assistance of AI. AI-generated code may contain errors or limitations; review and test it before relying on it.

## Development

```sh
npm install
npm run test:unit         # markdown-it rendering tests
npm run test:integration  # runs inside a downloaded copy of VS Code
npm run package           # builds the .vsix
```

## Releasing

1. Add the changes under a new version heading in `CHANGELOG.md`.
2. Update the version: `npm version <patch|minor|major> --no-git-tag-version`.
3. Commit, then tag and push: `git tag v<version>` and `git push origin master v<version>`.

Pushing the tag runs the release workflow, which tests and packages the extension and creates a GitHub release with the `.vsix` attached. Upload that `.vsix` to the Marketplace to publish it there.
