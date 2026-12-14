import * as vscode from 'vscode';

/** The subset of the built-in Git extension API (`vscode.git`, version 1) that this extension uses. */
interface GitApi {
	readonly state: 'uninitialized' | 'initialized';
	readonly onDidChangeState: vscode.Event<'uninitialized' | 'initialized'>;
	readonly onDidOpenRepository: vscode.Event<GitRepository>;
	getRepository(uri: vscode.Uri): GitRepository | null;
}

interface GitRepository {
	readonly rootUri: vscode.Uri;
	readonly state: {
		readonly HEAD: { readonly commit?: string } | undefined;
		readonly onDidChange: vscode.Event<void>;
	};
	show(ref: string, path: string): Promise<string>;
	getCommit(ref: string): Promise<{ readonly hash: string }>;
}

type Entry =
	| { readonly kind: 'loading' }
	/** `text` is undefined when the file has no baseline (not in a repository, or Git unavailable). */
	| { readonly kind: 'loaded'; readonly text: string | undefined };

/**
 * Loads and caches each Markdown file's content at the configured Git revision. Reads are
 * synchronous for the renderer; missing entries load in the background and then refresh previews.
 */
export class BaselineStore implements vscode.Disposable {
	readonly #entries = new Map<string, Entry>();
	readonly #watchedRepos = new Map<string, string | undefined>();
	readonly #disposables: vscode.Disposable[] = [];
	readonly #onDidChange: () => void;
	readonly #warnedRefs = new Set<string>();
	#api: Promise<GitApi | undefined> | undefined;

	constructor(onDidChange: () => void) {
		this.#onDidChange = onDidChange;
	}

	/** Returns the baseline text, or undefined if it is not (yet) available. */
	get(uri: vscode.Uri): string | undefined {
		const key = uri.toString();
		const entry = this.#entries.get(key);
		if (entry?.kind === 'loaded') {
			return entry.text;
		}
		if (!entry) {
			this.#entries.set(key, { kind: 'loading' });
			void this.#load(uri).then(text => {
				if (this.#entries.get(key)?.kind === 'loading') {
					this.#entries.set(key, { kind: 'loaded', text });
					if (text !== undefined) {
						this.#onDidChange();
					}
				}
			});
		}
		return undefined;
	}

	clear(): void {
		this.#entries.clear();
		this.#warnedRefs.clear();
	}

	dispose(): void {
		this.#disposables.forEach(d => d.dispose());
	}

	async #load(uri: vscode.Uri): Promise<string | undefined> {
		const api = await this.#getApi();
		const repo = api?.getRepository(uri);
		if (!repo) {
			return undefined;
		}
		this.#watch(repo);

		const ref = vscode.workspace.getConfiguration('markdownPreviewDiff', uri).get<string>('baseline') || 'HEAD';
		try {
			await repo.getCommit(ref);
		} catch {
			this.#warnMissingRef(ref, repo);
			return undefined;
		}
		try {
			return await repo.show(ref, uri.fsPath);
		} catch {
			// The revision exists but doesn't contain this file, so all of it is new.
			return '';
		}
	}

	#getApi(): Promise<GitApi | undefined> {
		this.#api ??= (async () => {
			try {
				const extension = vscode.extensions.getExtension<{ getAPI(version: 1): GitApi }>('vscode.git');
				const api = (await extension?.activate())?.getAPI(1);
				if (!api) {
					return undefined;
				}
				if (api.state !== 'initialized') {
					await new Promise<void>(resolve => {
						const listener = api.onDidChangeState(state => {
							if (state === 'initialized') {
								listener.dispose();
								resolve();
							}
						});
					});
				}
				// Repositories can be discovered after a file was first previewed.
				this.#disposables.push(api.onDidOpenRepository(() => this.#retryMissing()));
				return api;
			} catch (err) {
				console.warn('[markdown-preview-diff] Git extension unavailable', err);
				return undefined;
			}
		})();
		return this.#api;
	}

	#watch(repo: GitRepository): void {
		const root = repo.rootUri.toString();
		if (this.#watchedRepos.has(root)) {
			return;
		}
		this.#watchedRepos.set(root, repo.state.HEAD?.commit);
		this.#disposables.push(repo.state.onDidChange(() => {
			const commit = repo.state.HEAD?.commit;
			if (commit === this.#watchedRepos.get(root)) {
				return;
			}
			// A commit, checkout or reset can change what the baseline revision points to.
			this.#watchedRepos.set(root, commit);
			const prefix = root.endsWith('/') ? root : `${root}/`;
			for (const key of [...this.#entries.keys()]) {
				if (key.startsWith(prefix)) {
					this.#entries.delete(key);
				}
			}
			this.#onDidChange();
		}));
	}

	#retryMissing(): void {
		let changed = false;
		for (const [key, entry] of this.#entries) {
			if (entry.kind === 'loaded' && entry.text === undefined) {
				this.#entries.delete(key);
				changed = true;
			}
		}
		if (changed) {
			this.#onDidChange();
		}
	}

	#warnMissingRef(ref: string, repo: GitRepository): void {
		const key = `${repo.rootUri.toString()}|${ref}`;
		if (this.#warnedRefs.has(key)) {
			return;
		}
		this.#warnedRefs.add(key);
		void vscode.window.showWarningMessage(
			`Markdown Preview Diff: Git revision "${ref}" was not found in ${repo.rootUri.fsPath}, so changes aren't highlighted.`);
	}
}
