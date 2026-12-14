import { diffArrays } from 'diff';

/** A changed region. Ranges are 0-based, end-exclusive line indexes. */
export interface Hunk {
	readonly baseStart: number;
	readonly baseEnd: number;
	readonly curStart: number;
	readonly curEnd: number;
}

export interface LineDiff {
	readonly baseLines: readonly string[];
	readonly curLines: readonly string[];
	readonly hunks: readonly Hunk[];
}

const MAX_DIFF_MS = 2000;

export function splitLines(text: string): string[] {
	return text.split(/\r\n|\r|\n/);
}

export function computeLineDiff(baseText: string, curText: string): LineDiff {
	const baseLines = splitLines(baseText);
	const curLines = splitLines(curText);
	return { baseLines, curLines, hunks: computeHunks(baseLines, curLines) };
}

function computeHunks(base: string[], cur: string[]): Hunk[] {
	let prefix = 0;
	while (prefix < base.length && prefix < cur.length && base[prefix] === cur[prefix]) {
		prefix++;
	}
	let suffix = 0;
	while (suffix < base.length - prefix && suffix < cur.length - prefix
		&& base[base.length - 1 - suffix] === cur[cur.length - 1 - suffix]) {
		suffix++;
	}
	const baseMid = base.slice(prefix, base.length - suffix);
	const curMid = cur.slice(prefix, cur.length - suffix);
	if (baseMid.length === 0 && curMid.length === 0) {
		return [];
	}

	const changes = diffArrays(baseMid, curMid, { timeout: MAX_DIFF_MS });
	if (!changes) {
		// Diff gave up (very large rewrite): report the whole differing middle as one change.
		return [{ baseStart: prefix, baseEnd: prefix + baseMid.length, curStart: prefix, curEnd: prefix + curMid.length }];
	}

	const hunks: Hunk[] = [];
	let b = prefix;
	let c = prefix;
	let open: { baseStart: number; curStart: number } | undefined;
	const close = () => {
		if (open) {
			hunks.push({ baseStart: open.baseStart, baseEnd: b, curStart: open.curStart, curEnd: c });
			open = undefined;
		}
	};
	for (const change of changes) {
		const count = change.count ?? change.value.length;
		if (!change.added && !change.removed) {
			close();
			b += count;
			c += count;
			continue;
		}
		open ??= { baseStart: b, curStart: c };
		if (change.removed) {
			b += count;
		} else {
			c += count;
		}
	}
	close();
	return hunks;
}

/** Maps the start of a current-document line range to the corresponding baseline line. */
export function mapStartToBase(hunks: readonly Hunk[], curLine: number): number {
	let delta = 0;
	for (const h of hunks) {
		if (curLine < h.curStart) {
			break;
		}
		if (curLine < h.curEnd) {
			return h.baseStart;
		}
		delta = h.baseEnd - h.curEnd;
	}
	return curLine + delta;
}

/** Maps the (exclusive) end of a current-document line range to the corresponding baseline line. */
export function mapEndToBase(hunks: readonly Hunk[], curLineEnd: number): number {
	let delta = 0;
	for (const h of hunks) {
		if (curLineEnd <= h.curStart) {
			break;
		}
		if (curLineEnd <= h.curEnd) {
			return h.baseEnd;
		}
		delta = h.baseEnd - h.curEnd;
	}
	return curLineEnd + delta;
}
