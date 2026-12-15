import { test } from 'node:test';
import assert from 'node:assert/strict';
import MarkdownIt from 'markdown-it';
import { DiffContext, installPreviewDiff } from '../../src/previewDiff';

/** Mirrors the data-line source map that VS Code's Markdown engine adds. */
function sourceMap(md: MarkdownIt): void {
	md.core.ruler.push('source_map_data_attribute', state => {
		for (const token of state.tokens) {
			if (token.map && token.type !== 'inline') {
				token.attrSet('data-line', String(token.map[0]));
				token.attrJoin('class', 'code-line');
			}
		}
	});
}

function setup(context: Partial<DiffContext> & { baselineText: string }) {
	let active: DiffContext | undefined;
	const md = installPreviewDiff(new MarkdownIt(), env => (env as { doc?: boolean }).doc ? active : undefined);
	md.use(sourceMap);
	const render = (currentText: string, overrides: Partial<DiffContext> = {}) => {
		active = { showRemoved: true, ...context, currentText, ...overrides };
		const tokens = md.parse(currentText, {});
		return md.renderer.render(tokens, md.options, { doc: true });
	};
	return { md, render };
}

function count(haystack: string, needle: string): number {
	return haystack.split(needle).length - 1;
}

test('leaves unchanged documents identical to a normal render', () => {
	const text = '# Title\n\nSome text.\n';
	const { md, render } = setup({ baselineText: text });
	assert.equal(render(text), md.renderer.render(md.parse(text, {}), md.options, {}));
});

test('marks an added paragraph without showing removed content', () => {
	const { render } = setup({ baselineText: '# Title\n\nFirst.\n' });
	const html = render('# Title\n\nFirst.\n\nSecond.\n');
	assert.match(html, /<p[^>]*class="[^"]*md-diff-added[^"]*"[^>]*>Second\.<\/p>/);
	assert.doesNotMatch(html, /md-diff-removed/);
	assert.doesNotMatch(html, /<h1[^>]*md-diff/);
});

test('marks a modified paragraph and shows its previous version before it', () => {
	const { render } = setup({ baselineText: 'Intro.\n\nOld wording here.\n' });
	const html = render('Intro.\n\nNew wording here.\n');
	assert.match(html, /<p[^>]*md-diff-modified[^>]*>.*New.* wording here\.<\/p>/);
	const before = html.indexOf('data-md-diff-label="Before"');
	assert.ok(before >= 0 && before < html.indexOf('New'));
	assert.match(html, /md-diff-removed[^]*<p>.*Old.* wording here\.<\/p>/);
	assert.doesNotMatch(html, /<p[^>]*md-diff[^>]*>Intro/);
});

test('shows a deleted paragraph where it used to be, without scroll-sync markers', () => {
	const { render } = setup({ baselineText: 'Keep.\n\nGone paragraph.\n\n## Next\n' });
	const html = render('Keep.\n\n## Next\n');
	const removed = html.indexOf('data-md-diff-label="Removed"');
	assert.ok(removed > html.indexOf('Keep.') && removed < html.indexOf('<h2'));
	const removedHtml = html.slice(removed, html.indexOf('</div>', removed));
	assert.match(removedHtml, /<p>Gone paragraph\.<\/p>/);
	assert.doesNotMatch(removedHtml, /data-line|code-line/);
});

test('keeps a deletion and the next block\'s previous version in their original order', () => {
	const { render } = setup({ baselineText: 'Keep.\n\nGone paragraph.\n\n```js\nconst a = 1;\n```\n' });
	const html = render('Keep.\n\n```js\nconst a = 2;\n```\n');
	const gone = html.indexOf('Gone paragraph.');
	const oldNext = html.indexOf('const a = 1;');
	assert.ok(gone >= 0 && oldNext >= 0 && gone < oldNext, 'removed content appears in source order');
	assert.ok(oldNext < html.indexOf('const a = 2;'));
});

test('appends content deleted from the end of the document', () => {
	const { render } = setup({ baselineText: 'Keep.\n\nLast words.\n' });
	const html = render('Keep.\n');
	assert.ok(html.indexOf('Last words.') > html.indexOf('Keep.'));
	assert.match(html, /data-md-diff-label="Removed"/);
});

test('highlights only the changed item of a tight list', () => {
	const { render } = setup({ baselineText: '- one\n- two\n- three\n' });
	const html = render('- one\n- TWO\n- three\n');
	assert.match(html, /<li[^>]*>\s*<p[^>]*md-diff-tight[^>]*>TWO<\/p>\s*<\/li>/);
	assert.equal(count(html, 'md-diff-modified'), 1);
	const removed = html.indexOf('md-diff-removed');
	const changedItem = html.lastIndexOf('<li', html.indexOf('TWO'));
	assert.ok(removed >= 0 && removed < changedItem, 'previous version sits before the changed item, not inside it');
	assert.match(html.slice(removed, changedItem), /<li>two<\/li>/);
});

test('marks changed table rows and lists previous rows after the table', () => {
	const baselineText = '| A | B |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |\n';
	const { render } = setup({ baselineText });
	const html = render('| A | B |\n| - | - |\n| 1 | 2 |\n| 3 | 5 |\n');
	assert.match(html, /<tr[^>]*md-diff-modified[^>]*>\s*<td>3<\/td>\s*<td><span class="md-diff-word md-diff-word-added">5<\/span><\/td>/);
	const removed = html.indexOf('data-md-diff-label="Removed or previous rows"');
	assert.ok(removed > html.indexOf('</table>'));
	const removedHtml = html.slice(removed);
	assert.match(removedHtml, /<th>A<\/th>[^]*md-diff-word-removed">4<\/span>/);
	assert.doesNotMatch(removedHtml, /<td>1<\/td>/);
});

test('highlights changed table cell words and their previous values', () => {
	const { render } = setup({ baselineText: '| Task | Owner | Status |\n| --- | --- | --- |\n| Unit tests | Alex | In progress |\n' });
	const html = render('| Task | Owner | Status |\n| --- | --- | --- |\n| Unit tests | Alex | Complete |\n');
	assert.match(html, /<td><span class="md-diff-word md-diff-word-added">Complete<\/span><\/td>/);
	assert.match(html, /<td><span class="md-diff-word md-diff-word-removed">In progress<\/span><\/td>/);
	assert.match(html, /<tr class="md-diff-words">/);
	assert.equal(count(html, 'md-diff-word-added'), 1);
	assert.equal(count(html, 'md-diff-word-removed'), 1);
});

test('highlights adjacent modified table rows even when previous rows are hidden', () => {
	const { render } = setup({ baselineText: '| Task | Status |\n| --- | --- |\n| Tests | Pending |\n| Docs | Draft |\n' });
	const html = render('| Task | Status |\n| --- | --- |\n| Tests | Complete |\n| Docs | Published |\n', { showRemoved: false });
	assert.match(html, /md-diff-word-added">Complete<\/span>/);
	assert.match(html, /md-diff-word-added">Published<\/span>/);
	assert.equal(count(html, 'md-diff-word-added'), 2);
	assert.doesNotMatch(html, /md-diff-removed/);
});

test('keeps table cell formatting and marks words inserted into an empty cell', () => {
	const { render } = setup({ baselineText: '| Task | Notes |\n| --- | --- |\n| Tests | **Run** locally |\n| Docs | |\n' });
	const html = render('| Task | Notes |\n| --- | --- |\n| Tests | **Run** remotely |\n| Docs | Reviewed |\n');
	assert.match(html, /<strong>Run<\/strong> <span class="md-diff-word md-diff-word-added">remotely<\/span>/);
	assert.match(html, /md-diff-word-removed">locally<\/span>/);
	assert.match(html, /md-diff-word-added">Reviewed<\/span>/);
});

test('keeps whole-row highlights when a table change has unequal row counts', () => {
	const { render } = setup({ baselineText: '| Task | Status |\n| --- | --- |\n| Tests | Pending |\n| Legacy | Planned |\n' });
	const html = render('| Task | Status |\n| --- | --- |\n| Tests | Complete |\n');
	assert.match(html, /md-diff-modified/);
	assert.doesNotMatch(html, /md-diff-word-/);
	assert.match(html, /<td>Pending<\/td>/);
	assert.match(html, /<td>Legacy<\/td>/);
});

test('shows old text once when one change spans several new blocks', () => {
	const { render } = setup({ baselineText: 'Start.\n\nOld single paragraph.\n\nEnd.\n' });
	const html = render('Start.\n\nNew first.\n\nNew second.\n\nEnd.\n');
	assert.equal(count(html, 'Old single paragraph.'), 1);
	assert.equal(count(html, 'md-diff-modified'), 2);
});

test('hides removed content when showRemoved is off', () => {
	const { render } = setup({ baselineText: 'A.\n\nB.\n\nC.\n' });
	const html = render('A.\n\nB changed.\n', { showRemoved: false });
	assert.match(html, /md-diff-modified/);
	assert.doesNotMatch(html, /md-diff-removed|C\./);
});

test('treats every block of a new file as added', () => {
	const { render } = setup({ baselineText: '' });
	const html = render('# New\n\nText.\n');
	assert.match(html, /<h1[^>]*md-diff-added/);
	assert.match(html, /<p[^>]*md-diff-added/);
});

test('does not repeat page-level output from other plugins inside removed content', () => {
	const md = new MarkdownIt();
	const pluginRender = md.renderer.render.bind(md.renderer);
	md.renderer.render = (tokens, options, env) => '<span id="page-config"></span>' + pluginRender(tokens, options, env);
	installPreviewDiff(md, () => ({ baselineText: 'Old.\n', currentText: 'New.\n', showRemoved: true }));
	const html = md.renderer.render(md.parse('New.\n', {}), md.options, {});
	assert.match(html, /md-diff-removed[^]*Old/);
	assert.equal(count(html, 'id="page-config"'), 1);
});

test('does not mutate tokens that VS Code caches between renders', () => {
	let context: DiffContext | undefined = { baselineText: '- keep this a\n', currentText: '- keep this b\n', showRemoved: true };
	const plain = new MarkdownIt().use(sourceMap);
	const tokens = plain.parse('- keep this b\n', {});
	const expected = plain.renderer.render(tokens, plain.options, {});
	const md = installPreviewDiff(new MarkdownIt().use(sourceMap), () => context);
	assert.match(md.renderer.render(tokens, md.options, {}), /md-diff-word-added/);
	context = undefined;
	assert.equal(md.renderer.render(tokens, md.options, {}), expected);
});

test('highlights changed words in a modified paragraph and its previous version', () => {
	const { render } = setup({ baselineText: 'Intro.\n\nThe quick brown fox jumps over the dog.\n' });
	const html = render('Intro.\n\nThe quick red fox leaps over the lazy dog.\n');
	assert.match(html, /<p[^>]*md-diff-modified[^>]*>The quick <span class="md-diff-word md-diff-word-added">red<\/span> fox <span class="md-diff-word md-diff-word-added">leaps<\/span> over the <span class="md-diff-word md-diff-word-added">lazy<\/span> dog\.<\/p>/);
	assert.match(html, /class="md-diff-removed md-diff-words"[^]*The quick <span class="md-diff-word md-diff-word-removed">brown<\/span> fox <span class="md-diff-word md-diff-word-removed">jumps<\/span> over the dog\./);
});

test('joins neighbouring changed words and keeps inline formatting', () => {
	const { render } = setup({ baselineText: '- Restart **the api** with `old-cmd` today\n' });
	const html = render('- Restart **the backend service** with `new-cmd` today\n');
	assert.match(html, /<strong>the <span class="md-diff-word md-diff-word-added">backend service<\/span><\/strong>/);
	assert.match(html, /<span class="md-diff-word md-diff-word-added"><code>new-cmd<\/code><\/span>/);
	assert.match(html, /<span class="md-diff-word md-diff-word-removed"><code>old-cmd<\/code><\/span>/);
});

test('marks added words even when removed content is hidden', () => {
	const { render } = setup({ baselineText: 'Keep these words here.\n' });
	const html = render('Keep these new words here.\n', { showRemoved: false });
	assert.match(html, /these <span class="md-diff-word md-diff-word-added">new<\/span> words/);
	assert.doesNotMatch(html, /md-diff-removed/);
});

test('skips the previous version when words were only inserted', () => {
	const { render } = setup({ baselineText: '- Requires no migration; legacy\n  endpoints remain.\n' });
	const html = render('- Requires no migration; legacy dd\n  endpoints remain.\n');
	assert.match(html, /legacy <span class="md-diff-word md-diff-word-added">dd<\/span>/);
	assert.doesNotMatch(html, /md-diff-removed/);
});

test('leaves a mostly rewritten paragraph as a whole-block change', () => {
	const { render } = setup({ baselineText: 'Completely different sentence about cats.\n' });
	const html = render('A brand new line regarding dogs.\n');
	assert.match(html, /md-diff-modified/);
	assert.doesNotMatch(html, /md-diff-word|md-diff-words/);
});
