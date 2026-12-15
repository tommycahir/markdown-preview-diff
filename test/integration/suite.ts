import * as assert from 'node:assert/strict';
import * as cp from 'node:child_process';
import * as path from 'node:path';
import * as vscode from 'vscode';

async function render(document: vscode.TextDocument): Promise<string> {
	return vscode.commands.executeCommand<string>('markdown.api.render', document);
}

async function waitFor(description: string, check: () => Promise<boolean>, timeoutMs = 30000): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (await check()) {
			return;
		}
		await new Promise(resolve => setTimeout(resolve, 250));
	}
	throw new Error(`Timed out waiting for ${description}`);
}

/** Entry point used by @vscode/test-electron inside the extension host. */
export async function run(): Promise<void> {
	const repo = process.env.MD_PREVIEW_DIFF_REPO!;
	const document = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(repo, 'doc.md')));
	await vscode.window.showTextDocument(document);
	const config = vscode.workspace.getConfiguration('markdownPreviewDiff');
	await config.update('enabled', undefined, vscode.ConfigurationTarget.Global);
	await config.update('minimap.enabled', undefined, vscode.ConfigurationTarget.Global);

	// The first render starts loading the committed version in the background.
	let html = '';
	await waitFor('changes to be highlighted', async () => {
		html = await render(document);
		return html.includes('md-diff-');
	});
	assert.match(html, /class="markdown-preview-diff-minimap-config" data-enabled="true"/);
	assert.match(html, /<p[^>]*md-diff-modified[^>]*><span class="md-diff-word md-diff-word-added">New<\/span> wording\.<\/p>/);
	assert.match(html, /<p[^>]*md-diff-added[^>]*>Added paragraph\.<\/p>/);
	assert.match(html, /data-md-diff-label="Before"[^]*<span class="md-diff-word md-diff-word-removed">Old<\/span> wording\./);
	assert.match(html, /data-md-diff-label="Removed"[^]*Deleted paragraph\./);
	assert.doesNotMatch(html, /<p[^>]*md-diff[^>]*>Unchanged\./);
	assert.doesNotMatch(html, /<h1[^>]*md-diff/);
	assert.ok(html.split('id="markdown-mermaid"').length <= 2, 'built-in page-level markup is not repeated in removed blocks');
	console.log('ok - highlights changes against HEAD');

	// Unsaved edits are compared too.
	const edit = new vscode.WorkspaceEdit();
	edit.insert(document.uri, new vscode.Position(document.lineCount, 0), '\nUnsaved paragraph.\n');
	await vscode.workspace.applyEdit(edit);
	await waitFor('the unsaved edit to be highlighted', async () => {
		html = await render(document);
		return /<p[^>]*md-diff-added[^>]*>Unsaved paragraph\.<\/p>/.test(html);
	}, 10000);
	await document.save();
	console.log('ok - includes unsaved edits');

	await config.update('enabled', false, vscode.ConfigurationTarget.Global);
	html = await render(document);
	assert.doesNotMatch(html, /md-diff-/);
	await config.update('enabled', undefined, vscode.ConfigurationTarget.Global);
	console.log('ok - turning it off renders the normal preview');

	await config.update('minimap.enabled', false, vscode.ConfigurationTarget.Global);
	html = await render(document);
	assert.match(html, /class="markdown-preview-diff-minimap-config" data-enabled="false"/);
	const untitled = await vscode.workspace.openTextDocument({ language: 'markdown', content: '# Unsaved preview\n' });
	html = await render(untitled);
	assert.match(html, /class="markdown-preview-diff-minimap-config" data-enabled="false"/);
	await config.update('minimap.enabled', undefined, vscode.ConfigurationTarget.Global);
	console.log('ok - minimap can be disabled independently');

	cp.execFileSync('git', ['commit', '-q', '-am', 'update'], { cwd: repo });
	const afterCommit = new vscode.WorkspaceEdit();
	afterCommit.insert(document.uri, new vscode.Position(document.lineCount, 0), '\nAfter commit.\n');
	await vscode.workspace.applyEdit(afterCommit);
	await waitFor('the new commit to become the baseline', async () => {
		html = await render(document);
		return /md-diff-added[^>]*>After commit\./.test(html) && !/md-diff[^>]*>Added paragraph\./.test(html);
	});
	assert.doesNotMatch(html, /md-diff-removed|md-diff-modified/);
	console.log('ok - a new commit becomes the baseline');
}
