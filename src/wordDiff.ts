import { diffArrays } from 'diff';
import type MarkdownIt from 'markdown-it';

type Token = ReturnType<MarkdownIt['parse']>[number];

export type MakeToken = (type: string, tag: string, nesting: number) => Token;

/** A word (or punctuation mark) inside one inline child token. */
export interface WordPiece {
	readonly child: number;
	readonly start: number;
	readonly end: number;
	readonly text: string;
}

export interface WordMarks {
	readonly removed: readonly WordPiece[];
	readonly added: readonly WordPiece[];
}

const WORD = /[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu;

/** Below this share of common words, the block highlight alone is clearer than marking most words. */
const MIN_SHARED = 0.4;

function wordPieces(children: readonly Token[]): WordPiece[] {
	const result: WordPiece[] = [];
	children.forEach((child, index) => {
		if (child.type === 'text') {
			for (const match of child.content.matchAll(WORD)) {
				result.push({ child: index, start: match.index, end: match.index + match[0].length, text: match[0] });
			}
		} else if (child.type === 'code_inline') {
			result.push({ child: index, start: 0, end: child.content.length, text: `\`${child.content}\`` });
		}
	});
	return result;
}

/** Compares the words of two inline token lists; undefined when word marks wouldn't help. */
export function diffInlineWords(oldChildren: readonly Token[], newChildren: readonly Token[], minShared = MIN_SHARED): WordMarks | undefined {
	const oldPieces = wordPieces(oldChildren);
	const newPieces = wordPieces(newChildren);
	if (Math.max(oldPieces.length, newPieces.length) === 0 || (minShared > 0 && (oldPieces.length === 0 || newPieces.length === 0))) {
		return undefined;
	}
	const changes = diffArrays(oldPieces.map(p => p.text), newPieces.map(p => p.text), { timeout: 500 });
	if (!changes) {
		return undefined;
	}
	const removed: WordPiece[] = [];
	const added: WordPiece[] = [];
	let oldIndex = 0;
	let newIndex = 0;
	let shared = 0;
	for (const change of changes) {
		const count = change.value.length;
		if (change.added) {
			added.push(...newPieces.slice(newIndex, newIndex + count));
			newIndex += count;
		} else if (change.removed) {
			removed.push(...oldPieces.slice(oldIndex, oldIndex + count));
			oldIndex += count;
		} else {
			shared += count;
			oldIndex += count;
			newIndex += count;
		}
	}
	if (removed.length + added.length === 0 || shared / Math.max(oldPieces.length, newPieces.length) < minShared) {
		return undefined;
	}
	return { removed, added };
}

/** Returns a new child list with the marked words wrapped in highlight spans. */
export function markWords(children: readonly Token[], marks: readonly WordPiece[], kind: 'added' | 'removed', makeToken: MakeToken): Token[] {
	const byChild = new Map<number, WordPiece[]>();
	for (const piece of marks) {
		const list = byChild.get(piece.child);
		if (list) {
			list.push(piece);
		} else {
			byChild.set(piece.child, [piece]);
		}
	}
	const html = (content: string) => {
		const token = makeToken('html_inline', '', 0);
		token.content = content;
		return token;
	};
	const text = (content: string) => {
		const token = makeToken('text', '', 0);
		token.content = content;
		return token;
	};
	const open = `<span class="md-diff-word md-diff-word-${kind}">`;

	const result: Token[] = [];
	children.forEach((child, index) => {
		const marked = byChild.get(index);
		if (!marked) {
			result.push(child);
			return;
		}
		if (child.type !== 'text') {
			result.push(html(open), child, html('</span>'));
			return;
		}
		// Neighbouring changed words separated only by whitespace share one highlight.
		const ranges: [number, number][] = [];
		for (const piece of marked) {
			const last = ranges.at(-1);
			if (last && !child.content.slice(last[1], piece.start).trim()) {
				last[1] = piece.end;
			} else {
				ranges.push([piece.start, piece.end]);
			}
		}
		let position = 0;
		for (const [start, end] of ranges) {
			if (start > position) {
				result.push(text(child.content.slice(position, start)));
			}
			result.push(html(open), text(child.content.slice(start, end)), html('</span>'));
			position = end;
		}
		if (position < child.content.length) {
			result.push(text(child.content.slice(position)));
		}
	});
	return result;
}
