import type MarkdownIt from 'markdown-it';
import { computeLineDiff, Hunk, LineDiff, mapEndToBase, mapStartToBase } from './lineDiff';
import { diffInlineWords, MakeToken, markWords, WordMarks } from './wordDiff';

type Token = ReturnType<MarkdownIt['parse']>[number];
type RenderOptions = Parameters<MarkdownIt['renderer']['render']>[1];

export interface DiffContext {
	readonly baselineText: string;
	readonly currentText: string;
	readonly showRemoved: boolean;
	readonly minimapEnabled?: boolean;
}

export type DiffContextProvider = (env: unknown) => DiffContext | undefined;
export type MinimapEnabledProvider = (env: unknown) => boolean | undefined;

const NESTED = '__markdownPreviewDiffNested';

type ChangeKind = 'added' | 'modified';

interface Leaf {
	readonly open: number;
	/** Index of the matching close token, or the same as `open` for self-contained tokens. */
	readonly close: number;
	/** Where a previous version should be inserted, so it sits beside (not inside) list items and quotes. */
	readonly insertAt: number;
	readonly start: number;
	readonly end: number;
	readonly isRow: boolean;
	readonly table: number | undefined;
}

const CONTAINER_TYPES = new Set(['list_item_open', 'bullet_list_open', 'ordered_list_open', 'blockquote_open']);

interface TableInfo {
	readonly open: number;
	readonly close: number;
	readonly start: number;
	readonly end: number;
}

/**
 * Wraps the renderer so each render of a document compares its source with a baseline and
 * decorates changed blocks. Tokens are never mutated, because VS Code caches them across renders.
 */
export function installPreviewDiff(md: MarkdownIt, getContext: DiffContextProvider, getMinimapEnabled?: MinimapEnabledProvider): MarkdownIt {
	const renderer = md.renderer;
	const originalRender = renderer.render.bind(renderer);
	// Fragments use markdown-it's own render loop (still with every plugin's rules) so that
	// page-level additions other plugins make in render() aren't repeated inside each fragment.
	const baseRender = Object.getPrototypeOf(renderer).render as typeof renderer.render;
	const renderFragmentTokens = (fragment: Token[], options: RenderOptions, env: unknown) => baseRender.call(renderer, fragment, options, env);

	renderer.render = (tokens, options, env) => {
		if (env && typeof env === 'object' && (env as Record<string, unknown>)[NESTED]) {
			return originalRender(tokens, options, env);
		}
		let context: DiffContext | undefined;
		try {
			context = getContext(env);
		} catch {
			context = undefined;
		}
		const minimapEnabled = context?.minimapEnabled ?? getMinimapEnabled?.(env);
		const renderWithMinimapSetting = (html: string) => minimapEnabled === undefined
			? html
			: `${html}<span class="markdown-preview-diff-minimap-config" data-enabled="${minimapEnabled}"></span>\n`;
		if (!context) {
			return renderWithMinimapSetting(originalRender(tokens, options, env));
		}
		try {
			const decorated = decorateTokens(md, tokens, context, options, env, renderFragmentTokens);
			return renderWithMinimapSetting(originalRender(decorated, options, env));
		} catch (err) {
			console.error('[markdown-preview-diff] Failed to decorate preview', err);
			return renderWithMinimapSetting(originalRender(tokens, options, env));
		}
	};
	return md;
}

function decorateTokens(
	md: MarkdownIt,
	tokens: Token[],
	context: DiffContext,
	options: RenderOptions,
	env: unknown,
	renderFragmentTokens: (tokens: Token[], options: RenderOptions, env: unknown) => string,
): Token[] {
	const diff = computeLineDiff(context.baselineText, context.currentText);
	if (diff.hunks.length === 0) {
		return tokens;
	}

	const { leaves, tables, insertionPoints } = analyzeStructure(tokens);
	const replacements = new Map<number, Token>();
	const insertBefore = new Map<number, { baseStart: number; html: string }[]>();
	const tableRemoved = new Map<number, [number, number][]>();
	const tablePairs = new Map<number, Leaf>();
	const covered = new Set<number>();
	const TokenCtor = (md.core as unknown as { State: { prototype: { Token: new (type: string, tag: string, nesting: number) => Token } } }).State.prototype.Token;
	const makeToken: MakeToken = (type, tag, nesting) => new TokenCtor(type, tag, nesting);
	const renderFragment = (text: string) => {
		const fragment = parseFragment(md, text, env);
		return renderFragmentTokens(fragment.tokens, options, fragment.env);
	};

	const renderRemoved = (baseStart: number, baseEnd: number, label: string): string | undefined => {
		const text = trimBlankLines(diff.baseLines.slice(baseStart, baseEnd));
		if (!text) {
			return undefined;
		}
		return wrapRemoved(renderFragment(text), label);
	};

	for (const leaf of leaves) {
		const kind = changeKind(diff.hunks, leaf.start, leaf.end);
		if (!kind) {
			continue;
		}
		decorateLeaf(tokens, leaf, kind, replacements);

		if (kind !== 'modified') {
			continue;
		}
		if (leaf.isRow) {
			const hunk = diff.hunks.find(h => h.curStart <= leaf.start && h.curEnd > leaf.start);
			// Pair rows by position only when the changed region has the same number of old and new rows.
			if (hunk && hunk.baseEnd - hunk.baseStart === hunk.curEnd - hunk.curStart) {
				tablePairs.set(hunk.baseStart + leaf.start - hunk.curStart, leaf);
			}
		}
		// One changed region can span several new blocks; show each old line only once.
		let baseStart = mapStartToBase(diff.hunks, leaf.start);
		let baseEnd = mapEndToBase(diff.hunks, leaf.end);
		while (baseStart < baseEnd && covered.has(baseStart)) {
			baseStart++;
		}
		while (baseEnd > baseStart && covered.has(baseEnd - 1)) {
			baseEnd--;
		}
		for (let line = baseStart; line < baseEnd; line++) {
			covered.add(line);
		}
		if (baseEnd <= baseStart) {
			continue;
		}
		if (leaf.isRow && leaf.table !== undefined) {
			pushTo(tableRemoved, leaf.table, [baseStart, baseEnd]);
			continue;
		}
		const oldText = trimBlankLines(diff.baseLines.slice(baseStart, baseEnd));
		if (!oldText) {
			continue;
		}
		const fragment = parseFragment(md, oldText, env);
		const marks = highlightWords(tokens, leaf, fragment.tokens, replacements, makeToken);
		// When words were only inserted, the green word marks already say everything.
		if (context.showRemoved && marks?.removed.length !== 0) {
			const html = wrapRemoved(renderFragmentTokens(fragment.tokens, options, fragment.env), 'Before', marks !== undefined);
			pushTo(insertBefore, leaf.insertAt, { baseStart, html });
		}
	}

	const appendAtEnd: string[] = [];
	if (context.showRemoved) {
		for (const [start, end, position] of uncoveredDeletions(diff, covered)) {
			const table = tables.find(t => position > t.start && position < t.end);
			if (table) {
				pushTo(tableRemoved, table.open, [start, end]);
				continue;
			}
			const html = renderRemoved(start, end, 'Removed');
			if (!html) {
				continue;
			}
			const target = insertionPoints.find(i => tokens[i].map![0] >= position);
			if (target === undefined) {
				appendAtEnd.push(html);
			} else {
				pushTo(insertBefore, target, { baseStart: start, html });
			}
		}
	}

	const afterTable = new Map<number, string>();
	for (const [tableOpen, ranges] of tableRemoved) {
		const table = tables.find(t => t.open === tableOpen);
		if (!table) {
			continue;
		}
		const rowLines = ranges.flatMap(([s, e]) => Array.from({ length: e - s }, (_, i) => s + i))
			.filter(line => diff.baseLines[line].trim());
		const rows = rowLines.map(line => diff.baseLines[line]);
		if (rows.length === 0) {
			continue;
		}
		const header = diff.curLines.slice(table.start, Math.min(table.start + 2, table.end));
		const fragment = parseFragment(md, [...header, ...rows].join('\n'), env);
		for (const oldRow of analyzeStructure(fragment.tokens).leaves.filter(leaf => leaf.isRow)) {
			const currentRow = tablePairs.get(rowLines[oldRow.start - header.length]);
			if (currentRow?.table === tableOpen) {
				highlightTableWords(tokens, currentRow, fragment.tokens, oldRow, replacements, makeToken);
			}
		}
		if (context.showRemoved) {
			const html = renderFragmentTokens(fragment.tokens, options, fragment.env);
			afterTable.set(table.close, wrapRemoved(html, 'Removed or previous rows'));
		}
	}

	const htmlToken = (content: string): Token => {
		const token = new TokenCtor('html_block', '', 0);
		token.content = content;
		token.block = true;
		return token;
	};

	const result: Token[] = [];
	tokens.forEach((token, index) => {
		// Several old fragments can share an insertion point; keep them in their original order.
		const pending = [...(insertBefore.get(index) ?? [])].sort((a, b) => a.baseStart - b.baseStart);
		for (const { html } of pending) {
			result.push(htmlToken(html));
		}
		result.push(replacements.get(index) ?? token);
		const removedRows = afterTable.get(index);
		if (removedRows) {
			result.push(htmlToken(removedRows));
		}
	});
	for (const html of appendAtEnd) {
		result.push(htmlToken(html));
	}
	return result;
}

function analyzeStructure(tokens: Token[]): { leaves: Leaf[]; tables: TableInfo[]; insertionPoints: number[] } {
	const leaves: Leaf[] = [];
	const tables: TableInfo[] = [];
	const insertionPoints: number[] = [];
	const stack: { index: number; hasBlockChild: boolean }[] = [];
	const openTables: number[] = [];

	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		if (token.type === 'inline') {
			continue;
		}
		const currentTable = openTables.at(-1);

		if (token.type === 'tr_open' && token.map) {
			markParentHasChild(stack);
			const close = findClose(tokens, i);
			leaves.push({ open: i, close, insertAt: i, start: token.map[0], end: token.map[1], isRow: true, table: currentTable });
			i = close;
			continue;
		}

		if (token.map && token.nesting >= 0 && currentTable === undefined) {
			insertionPoints.push(i);
		}

		if (token.nesting === 1) {
			if (token.map) {
				markParentHasChild(stack);
			}
			stack.push({ index: i, hasBlockChild: false });
			if (token.type === 'table_open') {
				openTables.push(i);
			}
		} else if (token.nesting === -1) {
			const entry = stack.pop();
			if (token.type === 'table_close') {
				const open = openTables.pop();
				const map = open !== undefined ? tokens[open].map : null;
				if (open !== undefined && map) {
					tables.push({ open, close: i, start: map[0], end: map[1] });
				}
			}
			const openToken = entry ? tokens[entry.index] : undefined;
			if (entry && openToken?.map && !entry.hasBlockChild) {
				const start = openToken.map[0];
				leaves.push({ open: entry.index, close: i, insertAt: outermostContainer(tokens, stack, entry.index, start), start, end: openToken.map[1], isRow: false, table: currentTable });
			}
		} else if (token.map) {
			markParentHasChild(stack);
			leaves.push({ open: i, close: i, insertAt: outermostContainer(tokens, stack, i, token.map[0]), start: token.map[0], end: token.map[1], isRow: false, table: currentTable });
		}
	}
	return { leaves, tables, insertionPoints };
}

/** Walks up from a leaf through list items, lists and quotes that start on the same line. */
function outermostContainer(tokens: Token[], stack: { index: number }[], leafIndex: number, start: number): number {
	let result = leafIndex;
	for (let k = stack.length - 1; k >= 0; k--) {
		const ancestor = tokens[stack[k].index];
		if (!CONTAINER_TYPES.has(ancestor.type) || ancestor.map?.[0] !== start) {
			break;
		}
		result = stack[k].index;
	}
	return result;
}

function markParentHasChild(stack: { hasBlockChild: boolean }[]): void {
	const parent = stack.at(-1);
	if (parent) {
		parent.hasBlockChild = true;
	}
}

function findClose(tokens: Token[], openIndex: number): number {
	let depth = 0;
	for (let i = openIndex; i < tokens.length; i++) {
		depth += tokens[i].nesting;
		if (depth === 0) {
			return i;
		}
	}
	return openIndex;
}

function changeKind(hunks: readonly Hunk[], start: number, end: number): ChangeKind | undefined {
	let kind: ChangeKind | undefined;
	for (const h of hunks) {
		if (h.curStart >= end) {
			break;
		}
		const overlapsCurrent = h.curStart < h.curEnd && h.curStart < end && h.curEnd > start;
		const deletedInside = h.curStart === h.curEnd && h.curStart > start && h.curStart < end;
		if (!overlapsCurrent && !deletedInside) {
			continue;
		}
		if (h.baseEnd > h.baseStart) {
			return 'modified';
		}
		kind = 'added';
	}
	return kind;
}

function decorateLeaf(tokens: Token[], leaf: Leaf, kind: ChangeKind, replacements: Map<number, Token>): void {
	const open = cloneToken(tokens[leaf.open]);
	open.attrJoin('class', `md-diff-block md-diff-${kind}`);
	if (open.type === 'paragraph_open' && open.hidden) {
		// Tight list items hide <p>; show it so the highlight has an element to attach to.
		open.hidden = false;
		open.attrJoin('class', 'md-diff-tight');
		const close = cloneToken(tokens[leaf.close]);
		close.hidden = false;
		replacements.set(leaf.close, close);
	}
	replacements.set(leaf.open, open);
}

function cloneToken(token: Token): Token {
	const clone = Object.assign(Object.create(Object.getPrototypeOf(token)), token) as Token;
	clone.attrs = token.attrs ? token.attrs.map(([name, value]) => [name, value] as [string, string]) : null;
	return clone;
}

/** Yields [baseStart, baseEnd, currentPosition] for deleted baseline lines not shown elsewhere. */
function* uncoveredDeletions(diff: LineDiff, covered: Set<number>): Generator<[number, number, number]> {
	for (const h of diff.hunks) {
		let runStart: number | undefined;
		for (let line = h.baseStart; line <= h.baseEnd; line++) {
			const isFree = line < h.baseEnd && !covered.has(line);
			if (isFree && runStart === undefined) {
				runStart = line;
			} else if (!isFree && runStart !== undefined) {
				yield [runStart, line, h.curStart];
				runStart = undefined;
			}
		}
	}
}

/**
 * Marks changed words when a modified block and its old text are each a single run of inline
 * content. Returns the marked words, or undefined when the block keeps whole-block highlighting.
 */
function highlightWords(tokens: Token[], leaf: Leaf, oldTokens: Token[], replacements: Map<number, Token>, makeToken: MakeToken): WordMarks | undefined {
	const newInlines: number[] = [];
	for (let i = leaf.open + 1; i < leaf.close; i++) {
		if (tokens[i].type === 'inline') {
			newInlines.push(i);
		}
	}
	const oldInlines = oldTokens.filter(t => t.type === 'inline');
	if (newInlines.length !== 1 || oldInlines.length !== 1) {
		return undefined;
	}
	const index = newInlines[0];
	const inline = tokens[index];
	const oldInline = oldInlines[0];
	const marks = diffInlineWords(oldInline.children ?? [], inline.children ?? []);
	if (!marks) {
		return undefined;
	}
	const clone = cloneToken(inline);
	clone.children = markWords(inline.children ?? [], marks.added, 'added', makeToken);
	replacements.set(index, clone);
	// The old tokens were parsed just for this render, so they can be changed in place.
	oldInline.children = markWords(oldInline.children ?? [], marks.removed, 'removed', makeToken);
	return marks;
}

function highlightTableWords(tokens: Token[], row: Leaf, oldTokens: Token[], oldRow: Leaf, replacements: Map<number, Token>, makeToken: MakeToken): void {
	const cells = (list: Token[], leaf: Leaf) => {
		const indices: number[] = [];
		for (let i = leaf.open + 1; i < leaf.close; i++) {
			if (list[i].type === 'inline') {
				indices.push(i);
			}
		}
		return indices;
	};
	const currentCells = cells(tokens, row);
	const oldCells = cells(oldTokens, oldRow);
	if (currentCells.length !== oldCells.length) {
		return;
	}
	currentCells.forEach((index, column) => {
		const current = tokens[index];
		const previous = oldTokens[oldCells[column]];
		// Matching columns already provide context, even when a cell's entire value changed.
		const marks = diffInlineWords(previous.children ?? [], current.children ?? [], 0);
		if (!marks) {
			return;
		}
		const clone = cloneToken(current);
		clone.children = markWords(current.children ?? [], marks.added, 'added', makeToken);
		replacements.set(index, clone);
		previous.children = markWords(previous.children ?? [], marks.removed, 'removed', makeToken);
		oldTokens[oldRow.open].attrJoin('class', 'md-diff-words');
	});
}

function parseFragment(md: MarkdownIt, text: string, env: unknown): { tokens: Token[]; env: Record<string, unknown> } {
	const nestedEnv: Record<string, unknown> = { ...(env as object), [NESTED]: true };
	delete nestedEnv.slugifier;
	const tokens = md.parse(text, nestedEnv);
	for (const token of tokens) {
		// Removed content must not take part in editor/preview scroll synchronisation.
		if (token.attrs) {
			const attrs: [string, string][] = [];
			for (const [name, value] of token.attrs) {
				if (name === 'data-line') {
					continue;
				}
				const cleaned = name === 'class' ? value.split(/\s+/).filter(c => c && c !== 'code-line').join(' ') : value;
				if (name !== 'class' || cleaned) {
					attrs.push([name, cleaned]);
				}
			}
			token.attrs = attrs.length ? attrs : null;
		}
	}
	return { tokens, env: nestedEnv };
}

function wrapRemoved(html: string, label: string, wordLevel = false): string {
	const classes = wordLevel ? 'md-diff-removed md-diff-words' : 'md-diff-removed';
	return `<div class="${classes}" data-md-diff-label="${label}" title="${label}">\n${html}</div>\n`;
}

function trimBlankLines(lines: readonly string[]): string {
	let start = 0;
	let end = lines.length;
	while (start < end && !lines[start].trim()) {
		start++;
	}
	while (end > start && !lines[end - 1].trim()) {
		end--;
	}
	const kept = lines.slice(start, end);
	// Old nested list items keep their indentation; remove it so they don't render as code.
	const indent = Math.min(...kept.filter(l => l.trim()).map(l => /^[ \t]*/.exec(l)![0].length));
	return kept.map(l => l.slice(Math.min(indent, /^[ \t]*/.exec(l)![0].length))).join('\n');
}

function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
	const list = map.get(key);
	if (list) {
		list.push(value);
	} else {
		map.set(key, [value]);
	}
}
