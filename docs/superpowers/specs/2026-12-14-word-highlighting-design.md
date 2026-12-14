# Word-level highlighting in changed blocks

## Intent

A one-word edit currently highlights the whole block, so readers have to compare the *Before* box with the new text by eye. Show the changed words, the way the side-by-side diff editor does.

## Goals

- In a modified block, give the inserted or changed words a stronger green background.
- In the *Before* box, strike through and highlight in red only the removed words, and leave the unchanged words unstruck.
- Keep inline formatting (bold, links, inline code). A changed code span is marked as one unit.

## Non-goals

- Word highlights in table rows, code blocks, or old text that spans several paragraphs. These keep whole-block highlighting.
- A setting to turn word highlighting off.

## Anti-goals

- Confetti: if a block was mostly rewritten (under 40% of words shared), don't mark words, because the block highlight says it better.
- Mutating the token cache VS Code shares between renders.

## Approaches

1. **Diff the parsed inline tokens (chosen).** Compare the words in the old and new blocks' text and inline-code tokens, then split text tokens around the changes. This keeps the rendering from markdown-it and the other plugins, so formatting survives.
2. Diff the Markdown source and map the changes onto the rendered output. Rejected: markup characters (`**`, `[]()`) would show up as changes, and there is no reliable way to map source positions to rendered text.
3. Diff the rendered HTML. Rejected: it needs an HTML parser and is fragile with other plugins' output.

## Design

- This applies when a modified block and its old text each contain exactly one inline token (a paragraph, heading, or list item).
- Words are runs of letters, digits or `_`, or a single punctuation character. Whitespace is ignored when diffing.
- Neighbouring changed words separated only by whitespace share one `<span class="md-diff-word md-diff-word-added|removed">`.
- A *Before* box that has word marks gets the `md-diff-words` class. The CSS then strikes only `.md-diff-word-removed` text.
- Word highlights apply even when `showRemoved` is off.
- If words were only inserted, the *Before* box is left out, because the green marks already show the change. (Decided during implementation, after seeing the duplicated paragraph in a render.)
- Old list items in a *Before* box inherit the surrounding list's bullet style, instead of the nested-list circle.
