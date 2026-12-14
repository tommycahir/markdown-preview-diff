import * as vscode from 'vscode';
import type MarkdownIt from 'markdown-it';
import { BaselineStore } from './baseline';
import { DiffContext, installPreviewDiff } from './previewDiff';

const SECTION = 'markdownPreviewDiff';

export function activate(context: vscode.ExtensionContext) {
	let refreshTimer: ReturnType<typeof setTimeout> | undefined;
	const refreshPreviews = () => {
		clearTimeout(refreshTimer);
		refreshTimer = setTimeout(() => {
			void vscode.commands.executeCommand('markdown.preview.refresh');
		}, 50);
	};

	const store = new BaselineStore(refreshPreviews);
	context.subscriptions.push(
		store,
		{ dispose: () => clearTimeout(refreshTimer) },
		vscode.commands.registerCommand(`${SECTION}.toggle`, async () => {
			const config = vscode.workspace.getConfiguration(SECTION);
			await config.update('enabled', !config.get<boolean>('enabled', true), vscode.ConfigurationTarget.Global);
		}),
		vscode.commands.registerCommand(`${SECTION}.refresh`, () => {
			store.clear();
			refreshPreviews();
		}),
		vscode.workspace.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(`${SECTION}.baseline`)) {
				store.clear();
			}
			if (e.affectsConfiguration(SECTION)) {
				refreshPreviews();
			}
		}),
	);

	const getContext = (env: unknown): DiffContext | undefined => {
		const uri = (env as { currentDocument?: unknown } | undefined)?.currentDocument;
		if (!(uri instanceof vscode.Uri) || uri.scheme !== 'file') {
			return undefined;
		}
		const config = vscode.workspace.getConfiguration(SECTION, uri);
		if (!config.get<boolean>('enabled', true)) {
			return undefined;
		}
		const document = vscode.workspace.textDocuments.find(d => d.uri.toString() === uri.toString());
		if (!document) {
			return undefined;
		}
		const baselineText = store.get(uri);
		if (baselineText === undefined) {
			return undefined;
		}
		return {
			baselineText,
			currentText: document.getText(),
			showRemoved: config.get<boolean>('showRemoved', true),
		};
	};

	// The built-in Markdown extension calls this when it builds its markdown-it engine.
	return {
		extendMarkdownIt(md: MarkdownIt): MarkdownIt {
			return installPreviewDiff(md, getContext);
		},
	};
}
