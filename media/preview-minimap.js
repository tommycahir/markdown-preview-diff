(function () {
	'use strict';

	// Same proportions as VS Code's editor minimap: roughly a tenth of the rendered size.
	const SCALE = 0.1;
	const PANEL_WIDTH = 100;
	const GUTTER_WIDTH = 6;
	const MAP_WIDTH = PANEL_WIDTH - GUTTER_WIDTH;
	const MAX_WORDS = 40000;
	const BLOCK_SELECTOR = 'h1,h2,h3,h4,h5,h6,p,li,pre,td,th,blockquote,dt,dd';

	function minimapLayout(documentHeight, viewportHeight, scrollTop, minimapHeight, scale) {
		const overflow = documentHeight * scale - minimapHeight;
		if (overflow <= 0) {
			return { scale, offset: 0 };
		}
		const progress = Math.min(1, Math.max(0, scrollTop / Math.max(1, documentHeight - viewportHeight)));
		return { scale, offset: progress * overflow };
	}

	function mapBlock(rect, contentLeft, scale, mapWidth, kind, scaleX = scale) {
		const left = Math.min(mapWidth - 1, Math.max(0, (rect.left - contentLeft) * scaleX));
		const right = Math.min(mapWidth, Math.max(0, (rect.right - contentLeft) * scaleX));
		return {
			top: rect.top * scale,
			height: Math.max(1, (rect.bottom - rect.top) * scale),
			left,
			width: Math.max(1, right - left),
			kind,
		};
	}

	function viewportFrame(scrollTop, viewportHeight, layout) {
		return {
			top: scrollTop * layout.scale - layout.offset,
			height: viewportHeight * layout.scale,
		};
	}

	function clampScroll(value, documentHeight, viewportHeight) {
		return Math.min(Math.max(0, documentHeight - viewportHeight), Math.max(0, value));
	}

	function targetScroll(y, layout, documentHeight, viewportHeight) {
		return clampScroll((y + layout.offset) / layout.scale - viewportHeight / 2, documentHeight, viewportHeight);
	}

	function dragScroll(startScroll, deltaY, documentHeight, viewportHeight, minimapHeight, scale) {
		const visibleMap = Math.min(documentHeight * scale, minimapHeight);
		const track = Math.max(1, visibleMap - viewportHeight * scale);
		const ratio = (documentHeight - viewportHeight) / track;
		return clampScroll(startScroll + deltaY * ratio, documentHeight, viewportHeight);
	}

	function strokeStyle(kind, colors) {
		switch (kind) {
			case 'added':
			case 'added-text':
				return [colors.added, kind === 'added' ? 1 : 0.75];
			case 'modified':
			case 'modified-text':
				return [colors.modified, kind === 'modified' ? 1 : 0.75];
			case 'removed':
			case 'removed-text':
				return [colors.removed, kind === 'removed' ? 1 : 0.6];
			default:
				return [colors.text, 0.45];
		}
	}

	const api = { minimapLayout, mapBlock, viewportFrame, targetScroll, dragScroll, strokeStyle };
	if (typeof module === 'object' && module.exports) {
		module.exports = api;
		return;
	}
	if (typeof window === 'undefined' || typeof document === 'undefined') {
		return;
	}

	const INSTANCE_KEY = '__markdownPreviewDiffMinimap';
	const previousInstance = window[INSTANCE_KEY];
	if (previousInstance && typeof previousInstance.dispose === 'function') {
		previousInstance.dispose();
	}

	const VISIBLE_CLASS = 'markdown-preview-diff-has-minimap';
	let panel;
	let canvas;
	let context;
	let slider;
	let resizeObserver;
	let mutationObserver;
	let layoutFrame = 0;
	let paintFrame = 0;
	let drag;
	let cache;

	function isEnabled() {
		const config = document.querySelector('.markdown-preview-diff-minimap-config');
		return config?.dataset.enabled !== 'false';
	}

	function documentHeight() {
		return Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
	}

	function currentLayout() {
		return minimapLayout(documentHeight(), window.innerHeight, window.scrollY, window.innerHeight, SCALE);
	}

	function ensurePanel() {
		if (panel?.isConnected) {
			return;
		}
		panel = document.createElement('div');
		panel.className = 'markdown-preview-diff-minimap';
		panel.setAttribute('role', 'scrollbar');
		panel.setAttribute('aria-label', 'Document minimap');
		panel.setAttribute('aria-orientation', 'vertical');
		panel.setAttribute('aria-valuemin', '0');
		panel.tabIndex = 0;

		canvas = document.createElement('canvas');
		canvas.className = 'markdown-preview-diff-minimap-canvas';
		canvas.setAttribute('aria-hidden', 'true');
		context = canvas.getContext('2d');

		slider = document.createElement('div');
		slider.className = 'markdown-preview-diff-minimap-window';
		slider.setAttribute('aria-hidden', 'true');
		panel.append(canvas, slider);
		document.body.appendChild(panel);

		panel.addEventListener('pointerdown', onPointerDown);
		panel.addEventListener('pointermove', onPointerMove);
		panel.addEventListener('pointerup', endDrag);
		panel.addEventListener('pointercancel', endDrag);
		panel.addEventListener('keydown', onKeyDown);
	}

	function removePanel() {
		panel?.remove();
		panel = undefined;
		canvas = undefined;
		context = undefined;
		slider = undefined;
		document.documentElement.classList.remove(VISIBLE_CLASS);
	}

	function blockKind(element) {
		if (!element) {
			return 'unchanged';
		}
		if (element.closest('.md-diff-removed')) {
			return 'removed';
		}
		const changed = element.closest('.md-diff-added, .md-diff-modified');
		if (changed) {
			return changed.classList.contains('md-diff-added') ? 'added' : 'modified';
		}
		return 'unchanged';
	}

	function wordKind(textNode, fallback) {
		const word = textNode.parentElement?.closest('.md-diff-word');
		if (word?.classList.contains('md-diff-word-added')) {
			return 'added';
		}
		if (word?.classList.contains('md-diff-word-removed')) {
			return 'removed';
		}
		return fallback === 'unchanged' ? 'unchanged' : `${fallback}-text`;
	}

	function textNodes(content) {
		const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT, {
			acceptNode(node) {
				if (!node.nodeValue.trim() || panel?.contains(node)) {
					return NodeFilter.FILTER_REJECT;
				}
				const parent = node.parentElement;
				if (!parent || parent.closest('script, style, .markdown-preview-diff-minimap-config')) {
					return NodeFilter.FILTER_REJECT;
				}
				return NodeFilter.FILTER_ACCEPT;
			},
		});
		const nodes = [];
		while (walker.nextNode()) {
			nodes.push(walker.currentNode);
		}
		return nodes;
	}

	function pushRects(target, range, contentLeft, scaleX, kind) {
		for (const rect of range.getClientRects()) {
			if (rect.width > 0 && rect.height > 0) {
				target.push(mapBlock({
					top: rect.top + window.scrollY,
					bottom: rect.bottom + window.scrollY,
					left: rect.left,
					right: rect.right,
				}, contentLeft, SCALE, MAP_WIDTH, kind, scaleX));
			}
		}
	}

	function collect(content) {
		const contentRect = content.getBoundingClientRect();
		const contentLeft = contentRect.left;
		const scaleX = Math.min(SCALE, MAP_WIDTH / Math.max(1, contentRect.width));
		const nodes = textNodes(content);
		const wordCount = nodes.reduce((count, node) => count + (node.nodeValue.match(/\S+/g)?.length ?? 0), 0);
		const perWord = wordCount <= MAX_WORDS;
		const range = document.createRange();
		const words = [];
		for (const node of nodes) {
			const kind = wordKind(node, blockKind(node.parentElement.closest(BLOCK_SELECTOR) || node.parentElement));
			if (!perWord) {
				range.selectNodeContents(node);
				pushRects(words, range, contentLeft, scaleX, kind);
				continue;
			}
			const pattern = /\S+/g;
			let match;
			while ((match = pattern.exec(node.nodeValue))) {
				range.setStart(node, match.index);
				range.setEnd(node, match.index + match[0].length);
				pushRects(words, range, contentLeft, scaleX, kind);
			}
		}
		for (const rule of content.querySelectorAll('hr')) {
			range.selectNode(rule);
			pushRects(words, range, contentLeft, scaleX, blockKind(rule));
		}
		range.detach();

		const bars = [];
		for (const block of content.querySelectorAll('.md-diff-added, .md-diff-modified, .md-diff-removed')) {
			if (block.parentElement?.closest('.md-diff-removed')) {
				continue;
			}
			const rect = block.getBoundingClientRect();
			bars.push({
				top: (rect.top + window.scrollY) * SCALE,
				height: Math.max(2, rect.height * SCALE),
				kind: blockKind(block),
			});
		}
		return { words, bars };
	}

	function readColors() {
		const root = window.getComputedStyle(document.documentElement);
		const body = window.getComputedStyle(document.body);
		const added = root.getPropertyValue('--md-diff-added-bar').trim() || '#2ea043';
		const modified = root.getPropertyValue('--md-diff-modified-bar').trim() || '#d29922';
		const removed = root.getPropertyValue('--md-diff-removed-bar').trim() || '#f85149';
		const transparent = value => !value || value === 'transparent' || value === 'rgba(0, 0, 0, 0)';
		return {
			background: [body.backgroundColor, root.backgroundColor].find(value => !transparent(value)) || '',
			text: body.color || '#888',
			added,
			modified,
			removed,
		};
	}

	function rebuild() {
		layoutFrame = 0;
		if (!isEnabled()) {
			removePanel();
			cache = undefined;
			return;
		}
		if (window.innerHeight < 120 || documentHeight() <= window.innerHeight + 1) {
			if (panel) {
				panel.hidden = true;
			}
			document.documentElement.classList.remove(VISIBLE_CLASS);
			return;
		}
		ensurePanel();
		panel.hidden = false;
		document.documentElement.classList.add(VISIBLE_CLASS);
		const colors = readColors();
		panel.style.backgroundColor = colors.background;
		cache = { ...collect(document.querySelector('.markdown-body') || document.body), colors };
		paint();
	}

	function paint() {
		paintFrame = 0;
		if (!cache || !panel || panel.hidden) {
			return;
		}
		const minimapHeight = window.innerHeight;
		const pixelRatio = window.devicePixelRatio || 1;
		if (canvas.width !== PANEL_WIDTH * pixelRatio || canvas.height !== minimapHeight * pixelRatio) {
			canvas.width = PANEL_WIDTH * pixelRatio;
			canvas.height = minimapHeight * pixelRatio;
			canvas.style.width = `${PANEL_WIDTH}px`;
			canvas.style.height = `${minimapHeight}px`;
		}
		const layout = currentLayout();
		context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
		context.clearRect(0, 0, PANEL_WIDTH, minimapHeight);

		for (const bar of cache.bars) {
			const top = bar.top - layout.offset;
			if (top + bar.height < 0 || top > minimapHeight) {
				continue;
			}
			const [color] = strokeStyle(bar.kind, cache.colors);
			context.globalAlpha = 1;
			context.fillStyle = color;
			context.fillRect(1, top, 3, bar.height);
		}
		for (const word of cache.words) {
			const top = word.top - layout.offset;
			if (top + word.height < 0 || top > minimapHeight) {
				continue;
			}
			const [color, alpha] = strokeStyle(word.kind, cache.colors);
			context.globalAlpha = alpha;
			context.fillStyle = color;
			context.fillRect(GUTTER_WIDTH + word.left, top, word.width, word.height);
		}
		context.globalAlpha = 1;
		updateSlider(layout);
	}

	function updateSlider(layout) {
		const frame = viewportFrame(window.scrollY, window.innerHeight, layout);
		slider.style.top = `${frame.top}px`;
		slider.style.height = `${frame.height}px`;
		panel.setAttribute('aria-valuemax', String(Math.max(0, documentHeight() - window.innerHeight)));
		panel.setAttribute('aria-valuenow', String(Math.round(window.scrollY)));
	}

	function onPointerDown(event) {
		if (event.button !== 0) {
			return;
		}
		const bounds = panel.getBoundingClientRect();
		const y = event.clientY - bounds.top;
		const frame = viewportFrame(window.scrollY, window.innerHeight, currentLayout());
		let startScroll = window.scrollY;
		if (y < frame.top || y > frame.top + frame.height) {
			startScroll = targetScroll(y, currentLayout(), documentHeight(), window.innerHeight);
			window.scrollTo({ top: startScroll, behavior: 'auto' });
		}
		drag = { startY: event.clientY, startScroll };
		panel.classList.add('dragging');
		panel.setPointerCapture(event.pointerId);
		event.preventDefault();
	}

	function onPointerMove(event) {
		if (!drag) {
			return;
		}
		const top = dragScroll(drag.startScroll, event.clientY - drag.startY, documentHeight(), window.innerHeight, window.innerHeight, SCALE);
		window.scrollTo({ top, behavior: 'auto' });
	}

	function endDrag() {
		drag = undefined;
		panel?.classList.remove('dragging');
	}

	function onKeyDown(event) {
		let next;
		switch (event.key) {
			case 'ArrowDown': next = window.scrollY + 40; break;
			case 'ArrowUp': next = window.scrollY - 40; break;
			case 'PageDown': next = window.scrollY + window.innerHeight * 0.8; break;
			case 'PageUp': next = window.scrollY - window.innerHeight * 0.8; break;
			case 'Home': next = 0; break;
			case 'End': next = documentHeight(); break;
			default: return;
		}
		event.preventDefault();
		window.scrollTo({ top: clampScroll(next, documentHeight(), window.innerHeight), behavior: 'auto' });
	}

	function scheduleRebuild() {
		if (!layoutFrame) {
			layoutFrame = window.requestAnimationFrame(rebuild);
		}
	}

	function schedulePaint() {
		if (!paintFrame) {
			paintFrame = window.requestAnimationFrame(paint);
		}
	}

	function start() {
		rebuild();
		window.addEventListener('resize', scheduleRebuild);
		window.addEventListener('scroll', schedulePaint, { passive: true });
		window.addEventListener('load', scheduleRebuild);
		mutationObserver = new MutationObserver(records => {
			if (records.some(record => !panel?.contains(record.target) && record.target !== document.documentElement)) {
				scheduleRebuild();
			}
		});
		mutationObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'data-enabled'] });
		if (typeof ResizeObserver === 'function') {
			resizeObserver = new ResizeObserver(scheduleRebuild);
			resizeObserver.observe(document.querySelector('.markdown-body') || document.body);
		}
	}

	function dispose() {
		document.removeEventListener('DOMContentLoaded', start);
		window.removeEventListener('resize', scheduleRebuild);
		window.removeEventListener('scroll', schedulePaint);
		window.removeEventListener('load', scheduleRebuild);
		mutationObserver?.disconnect();
		resizeObserver?.disconnect();
		if (layoutFrame) {
			window.cancelAnimationFrame(layoutFrame);
		}
		if (paintFrame) {
			window.cancelAnimationFrame(paintFrame);
		}
		removePanel();
	}

	window[INSTANCE_KEY] = { dispose };
	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', start, { once: true });
	} else {
		start();
	}
})();
