"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

const LessonRenderer = require("../src/renderer/lesson-renderer");

const INHERITED = {
	type: "comment",
	text: "📋 <!DOCTYPE html>\n<html>\n</html>",
	fromStart: true,
};
const START_FILE = {
	type: "comment",
	text: "📋 <!DOCTYPE html>\n<html>\n</html>",
	fromStart: true,
	startFile: "index.html",
	startText: "<!DOCTYPE html>\n<html>\n</html>",
};
const AUTHORED = {
	type: "comment",
	text: "📋 const a = 1;\nconst b = 2;",
};

function fakeBlockDiv() {
	const classes = new Set();
	return {
		className: "",
		dataset: {},
		classList: {
			add: (c) => classes.add(c),
			remove: (...cs) => cs.forEach((c) => classes.delete(c)),
			contains: (c) => classes.has(c),
		},
	};
}

function makeRenderer({ blocks, selected = null, autoTyping = false }) {
	const calls = {
		selected: [],
		renders: 0,
		appended: [],
		islands: [],
		startCollapsed: [],
		sidebar: [],
	};
	const renderer = new LessonRenderer(
		{
			getAllBlocks: () => blocks,
			canMoveBlocks: () => true,
			canRemoveBlocks: () => true,
		},
		{
			isActive: () => autoTyping,
			getSelectedBlockIndex: () => selected,
			selectBlock: (i) => calls.selected.push(i),
			setSidebarEnabled: (enabled) => calls.sidebar.push(enabled),
			setStartCollapsed: (c) => calls.startCollapsed.push(c),
			attachTypePicker: () => {},
			attachCollapseButton: () => {},
			attachBlockIsland: (el, island) => {
				calls.islands.push(island);
				calls.appended.push(...(island.options || []));
			},
		},
		{},
	);
	renderer.render = () => {
		calls.renders++;
	};
	return { renderer, calls };
}

function renderBlock(renderer, blocks, blockIdx, autoTyping = false) {
	const blockDiv = fakeBlockDiv();
	renderer.renderTextSupportBlock({
		blockDiv,
		block: blocks[blockIdx],
		blockIdx,
		isAutoTypingActive: autoTyping,
		stepIndex: 0,
		steps: [],
	});
	return blockDiv;
}

test("an inherited paste starts collapsed to its first line", () => {
	const blocks = [INHERITED];
	const { renderer } = makeRenderer({ blocks });
	const div = renderBlock(renderer, blocks, 0);
	assert.equal(div.classList.contains("collapsed"), true);
	assert.equal(div.textContent, "📋 <!DOCTYPE html>...");
	assert.equal(div.title, undefined, "no native tooltip on a collapsed paste");
});

test("clicking an inherited paste expands it without selecting it", () => {
	const blocks = [INHERITED];
	const { renderer, calls } = makeRenderer({ blocks });

	renderer.handleBlockClick({}, blocks[0], 0);

	assert.deepEqual(calls.selected, []);
	assert.equal(calls.renders, 1);
	assert.equal(renderer.expandedStartFiles.has(0), true);

	const div = renderBlock(renderer, blocks, 0);
	assert.equal(div.classList.contains("collapsed"), false);
	assert.equal(div.textContent, INHERITED.text);
});

test("an expanded inherited paste is still read-only", () => {
	const blocks = [INHERITED];
	const { renderer } = makeRenderer({ blocks });
	renderer.toggleStartFile(0);
	const div = renderBlock(renderer, blocks, 0);
	assert.equal(div.contentEditable, false);
});

test("clicking an expanded inherited paste collapses it again", () => {
	const blocks = [INHERITED];
	const { renderer } = makeRenderer({ blocks });

	renderer.handleBlockClick({}, blocks[0], 0);
	renderer.handleBlockClick({}, blocks[0], 0);

	assert.equal(renderer.expandedStartFiles.has(0), false);
	assert.equal(
		renderBlock(renderer, blocks, 0).classList.contains("collapsed"),
		true,
	);
});

test("selecting a block never expands an inherited one", () => {
	const blocks = [INHERITED];
	const { renderer } = makeRenderer({ blocks, selected: 0 });
	assert.equal(
		renderBlock(renderer, blocks, 0).classList.contains("collapsed"),
		true,
	);
});

test("an authored paste still expands by selection, not by the include set", () => {
	const blocks = [AUTHORED];
	const collapsed = makeRenderer({ blocks });
	assert.equal(
		renderBlock(collapsed.renderer, blocks, 0).classList.contains(
			"collapsed",
		),
		true,
	);

	const open = makeRenderer({ blocks, selected: 0 });
	const div = renderBlock(open.renderer, blocks, 0);
	assert.equal(div.classList.contains("collapsed"), false);
	assert.equal(div.contentEditable, true);
});

function selectableRenderer(lm) {
	const state = { selected: null, renders: 0, collapse: null };
	const renderer = new LessonRenderer(
		{
			getAllBlocks: () => lm.data,
			canMoveBlocks: () => true,
			canRemoveBlocks: () => true,
		},
		{
			isActive: () => false,
			getSelectedBlockIndex: () => state.selected,
			deselectBlock: () => (state.selected = null),
			attachTypePicker: () => {},
			attachCollapseButton: (el, btn) => (state.collapse = btn),
			attachBlockIsland: (el, island) => {
				assert.equal(
					(island.tools || []).some((t) => t.title === "Collapse"),
					false,
					"collapse sits beside the type picker, not in the hover chip",
				);
			},
		},
		{},
	);
	renderer.render = () => state.renders++;
	const show = (i) => {
		state.collapse = null;
		return renderBlock(renderer, lm.data, i);
	};
	const closeTool = () => state.collapse;
	return { renderer, state, show, closeTool };
}

const NOTE = { type: "comment", text: "a note" };

test("an opened snippet stays open after the selection moves on, until ▲ collapses it", () => {
	const lm = { data: [{ ...AUTHORED }, { ...NOTE }] };
	const { state, show, closeTool } = selectableRenderer(lm);

	state.selected = 0;
	assert.equal(show(0).classList.contains("collapsed"), false);
	state.selected = 1;
	const stillOpen = show(0);
	assert.equal(stillOpen.classList.contains("collapsed"), false);
	assert.equal(stillOpen.contentEditable, true);
	assert.equal(closeTool().title, "Collapse");

	closeTool().onClick();
	assert.equal(state.renders, 1);
	assert.equal(
		state.selected,
		1,
		"collapsing one block leaves the selection alone",
	);
	assert.equal(show(0).classList.contains("collapsed"), true);
	assert.equal(closeTool(), null, "a collapsed snippet offers no ▲");

	state.selected = 0;
	show(0);
	closeTool().onClick();
	assert.equal(
		state.selected,
		null,
		"collapsing the selected snippet deselects it, or the selection would hold it open",
	);
	assert.equal(show(0).classList.contains("collapsed"), true);
});

test("a collapsed snippet opens on the first click, even with text selected elsewhere", () => {
	const blocks = [{ ...NOTE }, { ...AUTHORED }];
	const ui = {
		selected: 0,
		isActive: () => false,
		isMultiSelected: () => false,
		getSelectedBlockIndex() {
			return this.selected;
		},
		selectBlock(i) {
			this.selected = i;
		},
	};
	const renderer = new LessonRenderer({ getAllBlocks: () => blocks }, ui, {});
	const opened = [];
	renderer._rerenderAndFocus = (i) => opened.push(i);
	renderer._syncSidebar = () => {};
	renderer.refreshIsland = () => {};
	const elements = blocks.map(() => ({ ...fakeBlockDiv(), focus() {} }));
	global.window = { getSelection: () => ({ toString: () => "a word" }) };
	global.document = { querySelectorAll: () => elements };
	try {
		renderer.handleBlockClick({ clientX: 5, clientY: 5 }, blocks[1], 1);
	} finally {
		delete global.window;
		delete global.document;
	}
	assert.equal(ui.selected, 1);
	assert.deepEqual(opened, [1], "the snippet is re-rendered open");
});

test("an open snippet stays open through a move and an undo, and a copy starts closed", () => {
	const UndoManager = require("../src/renderer/undo-manager");
	const lm = {
		data: [{ ...AUTHORED }, { ...NOTE }],
		getAllBlocks() {
			return this.data;
		},
		markAsChanged() {},
	};
	const undo = new UndoManager(lm);
	const { state, show, closeTool } = selectableRenderer(lm);

	state.selected = 0;
	show(0);
	state.selected = null;

	undo.saveState("move");
	lm.data.reverse();
	assert.equal(show(1).classList.contains("collapsed"), false, "moved");
	undo.undo();
	assert.equal(show(0).classList.contains("collapsed"), false, "undone");

	lm.data.push(JSON.parse(JSON.stringify(lm.data[0])));
	assert.equal(show(2).classList.contains("collapsed"), true, "copied");

	undo.saveState("edit");
	lm.data[1].text = "an edited note";
	show(0);
	closeTool().onClick();
	undo.undo();
	assert.equal(
		show(0).classList.contains("collapsed"),
		true,
		"undoing an edit does not reopen a snippet closed after it",
	);
});

test("a click while auto-typing neither expands nor selects", () => {
	const blocks = [INHERITED];
	const { renderer, calls } = makeRenderer({ blocks, autoTyping: true });

	renderer.handleBlockClick({}, blocks[0], 0);

	assert.equal(renderer.expandedStartFiles.size, 0);
	assert.equal(calls.renders, 0);
	assert.deepEqual(calls.selected, []);
});

test("an expanded inherited paste stays collapsed once auto-typing starts", () => {
	const blocks = [INHERITED];
	const { renderer } = makeRenderer({ blocks });
	renderer.toggleStartFile(0);
	assert.equal(
		renderBlock(renderer, blocks, 0, true).classList.contains("collapsed"),
		true,
	);
});

test("dragging the scrollbar of an expanded paste does not fold it shut", () => {
	const blocks = [INHERITED];
	const { renderer, calls } = makeRenderer({ blocks });
	renderer.toggleStartFile(0);

	renderer.handleBlockClick(
		{ currentTarget: { clientWidth: 300 }, offsetX: 308 },
		blocks[0],
		0,
	);
	assert.equal(renderer.expandedStartFiles.has(0), true);

	renderer.handleBlockClick(
		{ currentTarget: { clientWidth: 300 }, offsetX: 120 },
		blocks[0],
		0,
	);
	assert.equal(renderer.expandedStartFiles.has(0), false);
	assert.deepEqual(calls.selected, []);
});

test("an open start file is editable, so anchors can be placed in it", () => {
	const blocks = [START_FILE];
	const { renderer } = makeRenderer({ blocks });
	renderer.toggleStartFile(0);
	const div = renderBlock(renderer, blocks, 0);
	assert.equal(div.contentEditable, true);
	assert.equal(div.classList.contains("start-file"), true);
	assert.equal(
		renderBlock(renderer, blocks, 0, true).contentEditable,
		"false",
		"but never while auto-typing: it is rendered collapsed and inert then",
	);
});

test("a click inside an open start file leaves it open, for the caret", () => {
	const blocks = [START_FILE];
	const { renderer, calls } = makeRenderer({ blocks });

	renderer.handleBlockClick({}, blocks[0], 0);
	assert.equal(renderer.expandedStartFiles.has(0), true, "the first opens it");
	renderer.handleBlockClick({}, blocks[0], 0);
	assert.equal(
		renderer.expandedStartFiles.has(0),
		true,
		"a second click places the caret instead of folding it shut",
	);
	assert.deepEqual(calls.selected, [], "and it is still never selected");
});

test("the ▾ on the left of an open start file is what folds it", () => {
	const blocks = [START_FILE];
	const { renderer, calls } = makeRenderer({ blocks });
	renderer._onFoldArrow = (e) => e.onArrow === true;
	renderer.toggleStartFile(0);

	renderer.handleBlockClick({ onArrow: false }, blocks[0], 0);
	assert.equal(
		renderer.expandedStartFiles.has(0),
		true,
		"the text takes the caret",
	);

	renderer.handleBlockClick({ onArrow: true }, blocks[0], 0);
	assert.equal(
		renderer.expandedStartFiles.has(0),
		false,
		"the arrow folds it",
	);
	assert.deepEqual(calls.selected, []);

	renderBlock(renderer, blocks, 0);
	renderer.toggleStartFile(0);
	renderBlock(renderer, blocks, 0);
	assert.equal(
		calls.islands.some((i) =>
			(i.tools || []).some((t) => t.title === "Collapse"),
		),
		false,
		"no fold chip in the top-right corner any more",
	);
});

test("the include row itself is never expandable", () => {
	const blocks = [{ type: "include", path: "./part_1.leo" }];
	const { renderer, calls } = makeRenderer({ blocks });

	renderer.handleBlockClick({}, blocks[0], 0);

	assert.equal(renderer.expandedStartFiles.size, 0);
	assert.equal(calls.renders, 0);
	assert.deepEqual(
		calls.startCollapsed,
		[],
		"no start folder, nothing to fold",
	);
});

const SLOT = { type: "include", dir: "server_2_start", files: 9 };

function renderSlot(renderer, block) {
	const blockDiv = { ...fakeBlockDiv(), style: {} };
	const next = renderer.renderIncludeBlock({ blockDiv, block, stepIndex: 4 });
	return { blockDiv, next };
}

test("the start row reads Starting Code (N files) and takes no step", () => {
	const { renderer } = makeRenderer({ blocks: [SLOT] });
	const { blockDiv, next } = renderSlot(renderer, SLOT);
	assert.equal(blockDiv.textContent, "Starting Code (9 files)");
	assert.equal(blockDiv.classList.contains("include-block"), true);
	assert.match(blockDiv.title, /server_2_start\//, "the folder is on hover");
	assert.match(blockDiv.title, /⚓ anchors/, "and so is the anchor hint");
	assert.equal(next, 4);

	const one = renderSlot(renderer, { ...SLOT, files: 1 }).blockDiv;
	assert.equal(one.textContent, "Starting Code (1 file)");

	const none = renderSlot(renderer, { type: "include", anchors: {} }).blockDiv;
	assert.equal(none.style.display, "none", "no start folder, no row");
});

test("the Starting Code section is folded until its row is clicked", () => {
	const blocks = [SLOT, START_FILE];
	const { renderer, calls } = makeRenderer({ blocks });
	assert.equal(renderer.startCollapsed, true, "folded by default");

	renderer.handleBlockClick({}, blocks[0], 0);
	assert.equal(renderer.startCollapsed, false);
	renderer.handleBlockClick({}, blocks[0], 0);
	assert.equal(renderer.startCollapsed, true);
	assert.deepEqual(calls.startCollapsed, [false, true]);
	assert.equal(
		calls.renders,
		0,
		"folding is a class on the container: the inherited blocks stay in " +
			"the DOM, so a .block index is still a data index",
	);
	assert.deepEqual(calls.selected, [], "and the row is never selected");
});

test("the section folds while auto-typing too, since nothing is re-rendered", () => {
	const blocks = [SLOT];
	const { renderer, calls } = makeRenderer({ blocks, autoTyping: true });
	renderer.handleBlockClick({}, blocks[0], 0);
	assert.equal(renderer.startCollapsed, false);
	assert.deepEqual(calls.startCollapsed, [false]);
	assert.equal(calls.renders, 0);
});

test("folding the section hides an open start file from the ⚓ keys", () => {
	const blocks = [SLOT, START_FILE];
	const { renderer, calls } = makeRenderer({ blocks });
	renderer.handleBlockClick({}, blocks[0], 0);
	renderer.expandedStartFiles.add(1);
	renderer.handleBlockClick({}, blocks[0], 0);
	assert.equal(calls.sidebar.at(-1), false);
	renderer.handleBlockClick({}, blocks[0], 0);
	assert.equal(
		calls.sidebar.at(-1),
		true,
		"showing the section again shows the file still open",
	);
});

test("inherited blocks are hidden by the section, on both surfaces", () => {
	const fs = require("node:fs");
	const path = require("node:path");
	const src = (p) =>
		fs
			.readFileSync(path.join(__dirname, "..", "src", p), "utf8")
			.replace(/\r\n/g, "\n");
	const css = src("shared/styles.css");
	assert.match(
		css,
		/\n\.start-collapsed \.block\.from-start \{\n\tdisplay: none;\n\}/,
	);
	assert.match(
		css,
		/\nbody:not\(\.mobile-view\) \.start-collapsed \.include-block::before \{\n\tcontent: "▸ ";/,
		"the ▸ / ▾ is the editor's; the phone cannot unfold it",
	);
	assert.match(
		src("remote.html"),
		/<div id="lesson-container" class="start-collapsed">/,
		"the phone is always folded",
	);
	const render = /\n\trender\(\) \{[\s\S]*?\n\t\}/.exec(
		src("renderer/lesson-renderer.js"),
	)[0];
	assert.ok(
		render.indexOf("setStartCollapsed(this.startCollapsed)") >
			render.indexOf("clearLessonContainer()"),
		"every render re-applies the section's state to the container",
	);
});
