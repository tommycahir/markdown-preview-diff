# Using Markdown Preview Diff

See changes rendered directly in VS Code's normal Markdown preview, without switching to a separate diff editor.

## Install

From the Marketplace: search for **Markdown Preview Diff** in the Extensions view (`Ctrl+Shift+X`) and select **Install**.

From a VSIX file, for example on a machine without Marketplace access:

1. Download `markdown-preview-diff-<version>.vsix` from the [GitHub releases](https://github.com/tommycahir/markdown-preview-diff/releases).
2. In the Extensions view, select the **...** menu, then **Install from VSIX...**, and choose the downloaded file.
3. Reload VS Code if prompted.

Alternatively, run this in a terminal:

```powershell
code --install-extension markdown-preview-diff-<version>.vsix
```

## Open the preview

1. Open a folder containing a Git repository with at least one commit.
2. Open a saved Markdown file in that repository.
3. Run **Markdown: Open Preview to the Side** from the Command Palette (`Ctrl+Shift+P`), or press `Ctrl+K`, then `V`.
4. Edit the Markdown. The preview updates and highlights differences from the file at `HEAD` (the current commit), including unsaved edits.

The initial preview may take a moment to load the committed version. It refreshes automatically when that version is ready.

## Try an example

Create a Markdown file containing this text and commit it using VS Code's Source Control view:

```markdown
# Shopping list

Buy milk.

Keep this paragraph.

Buy bread.

## Next trip
```

Then replace its contents with:

```markdown
# Shopping list

Buy oat milk.

Keep this paragraph.

## Next trip

Buy apples.
```

Open the preview to the side. You will see:

| Content | Preview appearance |
| --- | --- |
| `Buy oat milk.` | Amber highlight with `oat` marked in green. No **Before** block appears, because words were only added. |
| `Buy bread.` | Red **Removed** block with struck-through text. |
| `Buy apples.` | Green highlight for an added block. |
| `Shopping list`, `Next trip` and `Keep this paragraph.` | Normal rendering, because they are unchanged. |

After you save and commit these changes, they become the new baseline when using the default `HEAD` setting.

## Commands

Run these from the Command Palette:

| Command | Purpose |
| --- | --- |
| **Markdown Preview Diff: Toggle Change Highlighting** | Switch highlighting on or off. Also available through the diff button in the preview title bar. |
| **Markdown Preview Diff: Refresh Baseline** | Reload the Git version and refresh the preview. |

The toggle changes your user-level setting. An explicit workspace setting can override it; in that case, change the workspace setting instead.

## Settings

Open Settings and search for **Markdown Preview Diff**, or add these entries to your settings JSON:

```json
{
  "markdownPreviewDiff.enabled": true,
  "markdownPreviewDiff.baseline": "HEAD",
  "markdownPreviewDiff.showRemoved": true
}
```

- **enabled:** Turn highlighting on or off.
- **baseline:** Choose a Git revision. Use `HEAD` for changes since the current commit, `HEAD~1` to compare with the previous commit, or `main` to compare with that branch. The revision must exist locally.
- **showRemoved:** Set to `false` to hide deleted content and previous versions, keeping only the green and amber highlights.
- **minimap.enabled:** Show or hide the preview minimap. Like the editor's minimap, it sits beside the scrollbar, draws a small version of the text, and marks changes with green, amber and red bars in its left gutter. It appears when the document is taller than the viewport. Hover over it to see the visible area; click or drag to scroll. In long documents the minimap scrolls with the preview.

## GitHub-style preview

Markdown Preview Diff adds change markers; it does not select the preview's light or dark theme. Its highlight colours are translucent so the preview background remains visible.

## Troubleshooting

### No changes are highlighted

- Check that the file is inside a Git repository and the built-in Git extension is enabled.
- Check that the repository has a commit and the configured baseline revision exists.
- Check that **Markdown Preview Diff: Enabled** is on.
- Use **Markdown: Open Preview to the Side**, not a separate preview supplied by another extension.
- Wait for the first baseline load, then try **Markdown Preview Diff: Refresh Baseline**.
- A file identical to the baseline has no highlights. A saved file absent from an existing baseline is treated as entirely added.

### Some changed blocks have no word highlights

Changed words are marked in paragraphs, headings, list items and matched table cells. Code blocks and changes that split or merge paragraphs are highlighted as whole blocks. A paragraph, heading or list item that has been mostly rewritten (fewer than 40% of its words kept) is also highlighted as a whole, because marking nearly every word would be harder to read.

Table cells are compared by column when a changed region has the same number of old and new rows. Cells can highlight an entirely replaced value, such as **Pending** becoming **Complete**. When row counts differ or columns cannot be matched, the table keeps whole-row highlighting instead.

### Old table rows appear below the table

Previous or removed rows are shown in a separate table labelled **Removed or previous rows**, rather than inserted into the current table.

### Highlights appear in VS Code's rendered diff editor too

The plugin may also run in the native rendered Markdown diff view. Turn off highlighting if those extra markers are distracting.

### Highlighting stops after a VS Code update

The extension relies on an undocumented detail of the built-in preview. A future VS Code release could change it. See the [README](README.md#limitations) for the current limitations.
