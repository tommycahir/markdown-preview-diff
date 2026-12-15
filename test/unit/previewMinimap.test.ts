import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'node:path';

interface Layout {
	scale: number;
	offset: number;
}

interface Minimap {
	minimapLayout(
		documentHeight: number,
		viewportHeight: number,
		scrollTop: number,
		minimapHeight: number,
		scale: number,
	): Layout;
	mapBlock(
		rect: { top: number; bottom: number; left: number; right: number },
		contentLeft: number,
		scale: number,
		mapWidth: number,
		kind: 'added' | 'modified' | 'removed' | 'unchanged',
		scaleX?: number,
	): { top: number; height: number; left: number; width: number; kind: string };
	viewportFrame(scrollTop: number, viewportHeight: number, layout: Layout): { top: number; height: number };
	targetScroll(y: number, layout: Layout, documentHeight: number, viewportHeight: number): number;
	dragScroll(
		startScroll: number,
		deltaY: number,
		documentHeight: number,
		viewportHeight: number,
		minimapHeight: number,
		scale: number,
	): number;
	strokeStyle(
		kind: string,
		colors: { text: string; added: string; modified: string; removed: string },
	): [string, number];
}

function minimap(): Minimap {
	return require(path.resolve(__dirname, '../../../media/preview-minimap.js')) as Minimap;
}

test('keeps a fixed scale and only scrolls the minimap when the scaled document overflows it', () => {
	const { minimapLayout } = minimap();
	assert.deepEqual(minimapLayout(2000, 1000, 600, 400, 0.1), { scale: 0.1, offset: 0 });
	assert.deepEqual(minimapLayout(10000, 1000, 0, 400, 0.1), { scale: 0.1, offset: 0 });
	assert.deepEqual(minimapLayout(10000, 1000, 4500, 400, 0.1), { scale: 0.1, offset: 300 });
	assert.deepEqual(minimapLayout(10000, 1000, 9000, 400, 0.1), { scale: 0.1, offset: 600 });
});

test('maps a rendered word at the same scale horizontally and vertically', () => {
	const { mapBlock } = minimap();
	assert.deepEqual(
		mapBlock({ top: 500, bottom: 520, left: 200, right: 600 }, 100, 0.1, 100, 'modified'),
		{ top: 50, height: 2, left: 10, width: 40, kind: 'modified' },
	);
	assert.deepEqual(
		mapBlock({ top: 0, bottom: 20, left: 200, right: 1300 }, 100, 0.1, 100, 'unchanged'),
		{ top: 0, height: 2, left: 10, width: 90, kind: 'unchanged' },
	);
});

test('narrows wide content horizontally without changing the vertical scale', () => {
	assert.deepEqual(
		minimap().mapBlock({ top: 500, bottom: 520, left: 1100, right: 2100 }, 100, 0.1, 100, 'added', 0.05),
		{ top: 50, height: 2, left: 50, width: 50, kind: 'added' },
	);
});

test('places the slider relative to the scrolled minimap', () => {
	const { viewportFrame } = minimap();
	assert.deepEqual(viewportFrame(4500, 1000, { scale: 0.1, offset: 300 }), { top: 150, height: 100 });
	assert.deepEqual(viewportFrame(600, 1000, { scale: 0.1, offset: 0 }), { top: 60, height: 100 });
});

test('maps a minimap click to a centred scroll position, accounting for minimap scrolling', () => {
	const { targetScroll } = minimap();
	const layout = { scale: 0.1, offset: 300 };
	assert.equal(targetScroll(150, layout, 10000, 1000), 4000);
	assert.equal(targetScroll(0, { scale: 0.1, offset: 0 }, 10000, 1000), 0);
	assert.equal(targetScroll(400, { scale: 0.1, offset: 600 }, 10000, 1000), 9000);
});

test('drags the slider proportionally across the scrollable range', () => {
	const { dragScroll } = minimap();
	assert.equal(dragScroll(1000, 10, 10000, 1000, 400, 0.1), 1300);
	assert.equal(dragScroll(500, 10, 2000, 1000, 400, 0.1), 600);
	assert.equal(dragScroll(8900, 50, 10000, 1000, 400, 0.1), 9000);
	assert.equal(dragScroll(100, -50, 10000, 1000, 400, 0.1), 0);
});

test('colours gutter bars and tinted text by change kind', () => {
	const colors = { text: 'grey', added: 'green', modified: 'amber', removed: 'red' };
	const { strokeStyle } = minimap();
	assert.deepEqual(strokeStyle('modified', colors)[0], 'amber');
	assert.deepEqual(strokeStyle('modified-text', colors)[0], 'amber');
	assert.deepEqual(strokeStyle('added', colors)[0], 'green');
	assert.deepEqual(strokeStyle('removed-text', colors)[0], 'red');
	assert.deepEqual(strokeStyle('unchanged', colors)[0], 'grey');
});
