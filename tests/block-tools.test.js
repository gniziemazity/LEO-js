"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const SRC = path.join(__dirname, "..", "src");
const read = (rel) =>
	fs.readFileSync(path.join(SRC, rel), "utf-8").replace(/\r\n/g, "\n");

const LessonManager = require("../src/renderer/lesson-manager");
const BlockEditor = require("../src/renderer/block-editor");
const LessonRenderer = require("../src/renderer/lesson-renderer");
const UIManager = require("../src/renderer/ui-manager");
const { typeChoices, addChoices } = require("../src/renderer/block-types");
const { BLOCK_TYPES, getBlockType } = require("../src/shared/blocks");

const INCLUDE = { type: "include", path: "" };

function manager(blocks) {
	const lm = new LessonManager();
	lm.data = [INCLUDE, ...blocks].map((b) => ({ ...b }));
	lm.changes = 0;
	lm.markAsChanged = () => lm.changes++;
	return lm;
}

const PREFIX = Object.fromEntries(
	BLOCK_TYPES.map(([prefix, type]) => [type, prefix]),
);

test("changing type rewrites only the prefix", () => {
	const lm = manager([{ type: "comment", text: "What is UTF-8 for?" }]);
	for (const type of Object.keys(PREFIX)) {
		assert.equal(lm.setBlockType(1, type), true);
		assert.equal(lm.data[1].text, `${PREFIX[type]} What is UTF-8 for?`);
		assert.equal(getBlockType(lm.data[1].text), type);
	}
	assert.equal(lm.setBlockType(1, "note"), true);
	assert.equal(
		lm.data[1].text,
		"What is UTF-8 for?",
		"going back to a plain note must not leave a stray space or glyph",
	);
});

test("a multi-line body survives a type change untouched", () => {
	const body = "const a = 1;\n\tconst b = 2;\n";
	const lm = manager([{ type: "comment", text: `📋 ${body}` }]);
	lm.setBlockType(1, "question");
	assert.equal(lm.data[1].text, `❓ ${body}`);
	lm.setBlockType(1, "snippet");
	assert.equal(
		lm.data[1].text,
		`📋 ${body}`,
		"support-block text keeps raw newlines and tabs: a ↩ in a 📋 body pastes literally",
	);
});

test("leaving 📋 drops paste, which nothing else would ever read", () => {
	const lm = manager([{ type: "comment", text: "📋 x", paste: false }]);
	lm.setBlockType(1, "snippet");
	assert.equal(
		lm.data[1].paste,
		false,
		"staying 📋 keeps the teacher's choice",
	);
	lm.setBlockType(1, "question");
	assert.equal(
		"paste" in lm.data[1],
		false,
		"a stale paste:false would silently re-apply on the way back to 📋",
	);
});

test("leaving 🖼️/🌐 drops pin, but 🖼️↔🌐 keeps it", () => {
	const lm = manager([{ type: "comment", text: "🖼️ flex.webp", pin: true }]);
	lm.setBlockType(1, "web");
	assert.equal(
		lm.data[1].pin,
		true,
		"same checkbox on both, so it still means it",
	);
	lm.setBlockType(1, "image");
	assert.equal(lm.data[1].pin, true);
	for (const next of ["question", "snippet", "note"]) {
		const one = manager([{ type: "comment", text: "🌐 x", pin: true }]);
		one.setBlockType(1, next);
		assert.equal(
			"pin" in one.data[1],
			false,
			`pin survived a change to ${next}`,
		);
	}
});

test("a stray pin word in the body is not absorbed into the flag", () => {
	const lm = manager([{ type: "comment", text: "❓ do you pin notes?" }]);
	lm.setBlockType(1, "image");
	assert.equal(
		"pin" in lm.data[1],
		false,
		"_pinShorthand must not run here: changing the type is not typing the word",
	);
	assert.equal(lm.data[1].text, "🖼️ do you pin notes?");
});

test("Starting Code and inherited blocks cannot change type", () => {
	const lm = manager([
		{ type: "code", text: "let x;" },
		{ type: "comment", text: "📋 x", fromStart: true },
		{ type: "comment", text: "plain" },
	]);
	assert.equal(lm.setBlockType(0, "question"), false, "Starting Code");
	assert.equal(lm.setBlockType(2, "question"), false, "inherited");
	assert.equal(lm.setBlockType(3, "no-such-type"), false, "unknown type");
	assert.equal(lm.setBlockType(99, "question"), false, "out of range");
	assert.equal(lm.data[1].text, "let x;");
	assert.equal(lm.data[3].text, "plain");
	assert.equal(lm.changes, 0, "a refused change must not mark the plan dirty");
});

test("a code block changes type like any other, and back", () => {
	const lm = manager([{ type: "code", text: "let a = 1;\nlet b = 2;" }]);

	assert.equal(lm.setBlockType(1, "snippet"), true);
	assert.deepEqual(lm.data[1], {
		type: "comment",
		text: "📋 let a = 1;\nlet b = 2;",
	});

	assert.equal(lm.setBlockType(1, "code"), true);
	assert.deepEqual(
		lm.data[1],
		{ type: "code", text: "let a = 1;\nlet b = 2;" },
		"the prefix comes off and the block types again",
	);

	assert.equal(lm.setBlockType(1, "go-to"), true);
	assert.deepEqual(lm.data[1], {
		type: "go-to",
		target: "MAIN",
		note: "let a = 1; let b = 2;",
	});
	assert.equal(lm.setBlockType(1, "code"), true);
	assert.deepEqual(lm.data[1], {
		type: "code",
		text: "let a = 1; let b = 2;",
	});
});

test("text that becomes code is normalised like typed code", () => {
	const lm = manager([{ type: "comment", text: "\nstarts on a new line" }]);
	assert.equal(lm.setBlockType(1, "code"), true);
	assert.equal(
		lm.data[1].text,
		"↩starts on a new line",
		"a bare newline at the edge of a code block is a keystroke, not space",
	);
});

test("a note becomes a go-to, carrying its words into the note", () => {
	const lm = manager([{ type: "comment", text: "❓ check the header" }]);
	assert.equal(lm.setBlockType(1, "go-to"), true);
	assert.deepEqual(lm.data[1], {
		type: "go-to",
		target: "MAIN",
		note: "check the header",
	});
	assert.equal(
		"text" in lm.data[1],
		false,
		"a go-to holds a target and a note, never block text",
	);
});

test("a go-to becomes a note, carrying its note back into the text", () => {
	const lm = manager([
		{
			type: "go-to",
			target: "app.js",
			note: "why go here",
			typeName: false,
		},
	]);
	assert.equal(lm.setBlockType(1, "snippet"), true);
	assert.deepEqual(lm.data[1], { type: "comment", text: "📋 why go here" });
	assert.equal(
		"target" in lm.data[1] || "typeName" in lm.data[1],
		false,
		"the target and its Type name choice mean nothing on a note",
	);
});

test("multi-line text flattens into the one-line note, keeping every word", () => {
	const lm = manager([
		{ type: "comment", text: "first line\n\tsecond   line\n" },
	]);
	lm.setBlockType(1, "go-to");
	assert.equal(lm.data[1].note, "first line second line");
});

test("an empty note leaves no key behind either way", () => {
	const lm = manager([{ type: "comment", text: "   " }]);
	lm.setBlockType(1, "go-to");
	assert.equal("note" in lm.data[1], false);
	lm.setBlockType(1, "note");
	assert.equal(lm.data[1].text, "");
});

test("switching to a go-to drops the options that were a note's", () => {
	const lm = manager([{ type: "comment", text: "🖼️ flex.webp", pin: true }]);
	lm.setBlockType(1, "go-to");
	assert.equal("pin" in lm.data[1], false);
	assert.equal("paste" in lm.data[1], false);
});

test("a go-to keeps its target when it is already one", () => {
	const lm = manager([{ type: "go-to", target: "app.js", note: "here" }]);
	assert.equal(lm.setBlockType(1, "go-to"), true);
	assert.equal(lm.data[1].target, "app.js", "re-picking must not reset it");
});

test("a type change marks the plan as changed", () => {
	const lm = manager([{ type: "comment", text: "x" }]);
	lm.setBlockType(1, "question");
	assert.equal(lm.changes, 1);
});

test("addBlock reports where the block actually went", () => {
	const lm = manager([
		{ type: "comment", text: "a" },
		{ type: "comment", text: "b" },
	]);
	assert.equal(lm.addBlock("comment", 1, "mid"), 2);
	assert.equal(lm.data[2].text, "mid");
	assert.equal(lm.addBlock("comment", null, "end"), 4);
	assert.equal(lm.data[4].text, "end");
});

test("the first authored block sits after Starting Code and its inherited blocks", () => {
	assert.equal(
		manager([{ type: "comment", text: "a" }]).firstAuthoredIndex(),
		1,
	);
	const lm = manager([
		{ type: "go-to", target: "index.html", fromStart: true },
		{ type: "comment", text: "📋 x", fromStart: true },
		{ type: "comment", text: "mine" },
	]);
	assert.equal(lm.firstAuthoredIndex(), 3);
	assert.equal(manager([]).firstAuthoredIndex(), 1);
});

test("moveBlocks never crosses Starting Code, the inherited blocks, or the end", () => {
	const lm = manager([
		{ type: "comment", text: "📋 x", fromStart: true },
		{ type: "comment", text: "first" },
		{ type: "comment", text: "last" },
	]);
	assert.equal(lm.canMoveBlocks([2], -1), false, "into the inherited run");
	assert.equal(
		lm.canMoveBlocks([1], 1),
		false,
		"an inherited block cannot move",
	);
	assert.equal(lm.canMoveBlocks([0], 1), false, "Starting Code cannot move");
	assert.equal(lm.canMoveBlocks([3], 1), false, "past the end");
	assert.equal(lm.canMoveBlocks([2], 1), true);
	assert.equal(lm.moveBlocks([2], -1), false);
	assert.equal(lm.changes, 0);
	assert.deepEqual(
		lm.data.map((b) => b.text || b.type),
		["include", "📋 x", "first", "last"],
	);
});

function editorFor(lm, selected = null) {
	const log = [];
	const ui = {
		sel: selected,
		getSelectedBlockIndex: () => ui.sel,
		selectBlock: (i) => {
			ui.sel = i;
			log.push(["select", i]);
		},
		deselectBlock: () => {
			ui.sel = null;
		},
	};
	const renderer = { render: () => log.push(["render"]) };
	const undo = {
		saveState: (label) => log.push(["undo", label, JSON.stringify(lm.data)]),
	};
	const editor = new BlockEditor(lm, ui, renderer, undo);
	editor.focusNewBlock = () => {};
	return { editor, ui, log };
}

test("adding at a seam inserts there and selects the new block", () => {
	const lm = manager([
		{ type: "comment", text: "a" },
		{ type: "comment", text: "b" },
	]);
	const { editor, ui, log } = editorFor(lm, 2);
	const before = JSON.stringify(lm.data);
	assert.equal(editor.addBlock("code", null, 1), 2);
	assert.equal(lm.data[2].type, "code");
	assert.equal(ui.sel, 2, "the seam decides, not the current selection");
	assert.equal(log[0][2], before, "undo is saved before the plan changes");
});

test("adding with nothing selected selects the block it appended", () => {
	const lm = manager([{ type: "comment", text: "a" }]);
	const { editor, ui } = editorFor(lm, null);
	editor.addBlock("comment");
	assert.equal(lm.data.length, 3);
	assert.equal(
		ui.sel,
		2,
		"it used to select index 0, which is the Starting Code row",
	);
});

test("a move saves undo first and the selection follows the block", () => {
	const lm = manager([
		{ type: "comment", text: "a" },
		{ type: "comment", text: "b" },
	]);
	const { editor, ui, log } = editorFor(lm, 1);
	const before = JSON.stringify(lm.data);
	editor.moveBlocks([1], 1);
	assert.equal(lm.data[2].text, "a");
	assert.equal(ui.sel, 2);
	assert.deepEqual(log[0].slice(0, 2), ["undo", "move-block"]);
	assert.equal(log[0][2], before);
});

test("a refused move or type change leaves undo alone", () => {
	const lm = manager([{ type: "comment", text: "x", fromStart: true }]);
	const { editor, log } = editorFor(lm, 1);
	editor.moveBlocks([1], -1);
	editor.moveBlocks([1], 1);
	editor.setType(1, "question");
	assert.deepEqual(
		log,
		[],
		"saving then rolling back would push a phantom entry onto the redo stack",
	);
});

test("delete and format act on the block they were pressed on", () => {
	const lm = manager([
		{ type: "comment", text: "a" },
		{ type: "code", text: "<div><p>x</p></div>" },
	]);
	const { editor } = editorFor(lm, null);
	editor.formatBlock(2);
	assert.notEqual(lm.data[2].text, "<div><p>x</p></div>");
	editor.removeBlocks([1]);
	assert.equal(lm.data.length, 2);
	assert.equal(lm.data[1].type, "code");
});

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

function renderIsland(
	blocks,
	blockIdx,
	{ selected = blockIdx, autoTyping = false } = {},
) {
	const lm = manager(blocks);
	const islands = [];
	const pickers = [];
	const renderer = new LessonRenderer(
		lm,
		{
			isActive: () => autoTyping,
			getSelectedBlockIndex: () => selected,
			attachBlockIsland: (el, island) => islands.push(island),
			attachTypePicker: (el, picker) => pickers.push(picker),
		},
		{},
	);
	const block = lm.data[blockIdx];
	const blockDiv = fakeBlockDiv();
	const ctx = {
		blockDiv,
		block,
		blockIdx,
		isAutoTypingActive: autoTyping,
		stepIndex: 0,
		steps: [],
	};
	if (block.type === "comment") renderer.renderTextSupportBlock(ctx);
	else if (block.type === "code") {
		renderer.makeCodeBlockEditable = () => {};
		renderer.renderCodeBlock(ctx);
	}
	assert.ok(
		islands.length <= 3,
		"three chips: add above, the block's own actions, add below",
	);
	const row = (className) =>
		islands.find((i) => i.className === className) || { tools: [] };
	return {
		...(islands.find((i) => !i.className) || { tools: [] }),
		above: row("block-opt-above").tools,
		below: row("block-opt-below").tools,
		picker: pickers[0] || null,
	};
}

const glyphs = (island) => island.tools.map((t) => t.glyph);
const ADDS = ["+⌨", "+💬", "+❓", "+🖼️", "+🌐", "+📋", "+➡️"];
const ABOVE = [...ADDS, "📥"];
const BELOW = [...ADDS, "📥"];
const CHIP = ["⧉", "▲", "🗑️", "▼"];
const tool = (island, glyph) => island.tools.find((t) => t.glyph === glyph);
const rowGlyphs = (island) => [
	island.above.map((t) => t.glyph),
	island.below.map((t) => t.glyph),
];

test("a support block carries up, down and delete, and its symbol is the type picker", () => {
	const island = renderIsland(
		[
			{ type: "comment", text: "a" },
			{ type: "comment", text: "❓ b" },
			{ type: "comment", text: "c" },
		],
		2,
	);
	assert.deepEqual(glyphs(island), CHIP);
	assert.deepEqual(
		island.tools.map((t) => !!t.stacked),
		[false, true, true, true],
		"up, delete and down are one column, so both arrows show at once",
	);
	assert.equal(
		island.picker.glyph,
		"❓",
		"the type picker is the block's own symbol, not a tool in the chip",
	);
	assert.deepEqual(
		rowGlyphs(island),
		[ABOVE, BELOW],
		"adding above rides the top seam, adding below the bottom one",
	);
	assert.equal(
		island.tools.some((t) => t.disabled),
		false,
	);
});

test("a code block carries the same tools; format lives in the sidebar", () => {
	const island = renderIsland([{ type: "code", text: "x" }], 1);
	assert.deepEqual(glyphs(island), CHIP);
	assert.equal(
		island.picker.glyph,
		"⌨",
		"code has a symbol so it can be converted",
	);
	assert.deepEqual(rowGlyphs(island), [ABOVE, BELOW]);
});

test("copy, move and delete only appear on hover; the symbol is always there", () => {
	const island = renderIsland([{ type: "comment", text: "a" }], 1);
	assert.deepEqual(
		island.tools.map((t) => /\bblock-tool-hover\b/.test(t.className)),
		[true, true, true, true],
	);
	assert.equal(island.picker.disabled, false);
});

test("the last authored block cannot be deleted", () => {
	const only = renderIsland([{ type: "comment", text: "a" }], 1);
	assert.equal(
		tool(only, "🗑️").disabled,
		true,
		"nothing would be left to add to",
	);
	const two = renderIsland(
		[
			{ type: "comment", text: "a" },
			{ type: "comment", text: "b" },
		],
		1,
	);
	assert.equal(tool(two, "🗑️").disabled, false);
	const lm = manager([{ type: "comment", text: "a" }]);
	assert.equal(
		lm.canRemoveBlocks([0]),
		false,
		"Starting Code is not deletable",
	);
	assert.equal(lm.canRemoveBlocks([1]), false);
	const { editor } = editorFor(lm, 1);
	editor.removeBlocks([1]);
	assert.equal(lm.data.length, 2);
});

test("the arrows are disabled where the block cannot go", () => {
	const island = renderIsland([{ type: "comment", text: "only" }], 1);
	assert.equal(
		tool(island, "▲").disabled,
		true,
		"nothing may go above Starting Code",
	);
	assert.equal(tool(island, "▼").disabled, true);
});

test("an unselected block still carries its one-click actions", () => {
	const blocks = [{ type: "comment", text: "a" }];
	const island = renderIsland(blocks, 1, { selected: null });
	assert.deepEqual(
		[glyphs(island), ...rowGlyphs(island)],
		[CHIP, ABOVE, BELOW],
		"moving or deleting a block should not cost a selecting click first",
	);
	assert.equal(
		island.picker.glyph,
		"💬",
		"and the type is on show whether or not the block is selected",
	);
});

test("nothing is offered while auto-typing, or on a block you may not touch", () => {
	const blocks = [{ type: "comment", text: "a" }];
	const autoTyping = renderIsland(blocks, 1, { autoTyping: true });
	assert.deepEqual([autoTyping.tools, ...rowGlyphs(autoTyping)], [[], [], []]);
	assert.equal(
		autoTyping.picker.disabled,
		true,
		"the symbol stays, so nothing shifts when auto-typing starts, but it is inert",
	);
	const inherited = renderIsland(
		[{ type: "comment", text: "x", fromStart: true }],
		1,
	);
	assert.deepEqual(
		[inherited.tools, ...rowGlyphs(inherited)],
		[[], [], []],
		"inherited blocks are context; giving them ✕ would make them deletable",
	);
	assert.equal(
		inherited.picker,
		null,
		"and a type picker would let a start file be converted",
	);
});

test("add above and add below land on the right side of the block", () => {
	const lm = manager([
		{ type: "comment", text: "first" },
		{ type: "comment", text: "second" },
	]);
	const added = [];
	const renderer = new LessonRenderer(
		lm,
		{ isActive: () => false, getSelectedBlockIndex: () => null },
		{},
	);
	renderer.blockEditor = {
		addBlock: (type, text, after) => added.push([type, after]),
	};
	const above = renderer._addRow(lm.data[2], 2, false, "above");
	const below = renderer._addRow(lm.data[2], 2, false, "below");
	above[1].onClick();
	below[1].onClick();
	assert.deepEqual(
		added,
		[
			["comment", 1],
			["comment", 2],
		],
		"add-above on block i inserts after i-1; add-below inserts after i",
	);
	assert.deepEqual(
		[above.map((t) => t.glyph), below.map((t) => t.glyph)],
		[ABOVE, BELOW],
		"a note and a code block are the two types a lesson alternates",
	);
});

test("the controls are revealed by hover", () => {
	const css = read("shared/styles.css");
	assert.match(css, /\n\.block-tool-hover \{\n\tdisplay: none;\n\}/);
	assert.match(
		css,
		/\n\.block-opt:not\(:has\(> :not\(\.block-tool-hover\)\)\) \{\n\tdisplay: none;\n\}/,
		"an island holding only hover actions would otherwise show as an " +
			"empty chip on every block",
	);
	assert.match(
		css,
		/:where\(body:not\(\.mobile-view\)\) \.block:hover > \.block-opt \{\n\tdisplay: flex;/,
	);
	assert.equal(
		/\.block\.selected > \.block-opt|\.block\.selected \.block-tool-hover/.test(
			css,
		),
		false,
		"a selected block that is not under the pointer shows no controls: " +
			"hover is the only thing that reveals them",
	);
	assert.match(
		/\.block-opt \{[\s\S]*?\n\}/.exec(css)[0],
		/\n\tright: 0;/,
		"and the chip with the picker and delete shares that right edge",
	);
	assert.match(
		css,
		/\.block-opt \.block-tool \{\n\tfont-size: 10px;\n\theight: 15px;/,
		"an emoji renders taller than its own font-size — the + buttons " +
			"measured 26px against the ▲'s 15px — so the height is pinned, or " +
			"the three chips do not all fit a one-line block",
	);
	assert.match(
		css,
		/\.block-opt-above \{\n\ttop: 0;\n\ttransform: translateY\(-50%\);/,
		"add-above straddles the seam above the block, half in each neighbour",
	);
	assert.match(
		css,
		/\.block-opt-below \{\n\ttop: auto;\n\tbottom: 0;\n\ttransform: translateY\(50%\);/,
		"and add-below the seam under it, by half its own height so the shift " +
			"follows the font size",
	);
	const block = /\n\.block \{[\s\S]*?\n\}/.exec(css)[0];
	assert.doesNotMatch(
		block,
		/border-bottom/,
		"a bottom border puts a line between the two rows' anchors: `bottom: 0` " +
			"is the padding edge above it, the next block's `top: 0` is below it, " +
			"so moving to the neighbour shifted the row by one device pixel",
	);
	assert.match(block, /box-shadow: var\(--block-separator\);/);
	for (const rule of [
		/\.block\.multi-selected \{[\s\S]*?\n\}/,
		/\.go-to-block\.active-block \{[\s\S]*?\n\}/,
	]) {
		assert.match(
			rule.exec(css)[0],
			/box-shadow:\n\t\tvar\(--block-separator\),/,
			"a block with a shadow of its own keeps the separator in it",
		);
	}
	assert.match(
		css,
		/\.block-opt \{[\s\S]*?\n\ttop: 50%;[\s\S]*?\n\ttransform: translateY\(-50%\);/,
		"which leaves the picker and delete in the gap between the two rows",
	);
	assert.match(
		css,
		/:where\(body:not\(\.mobile-view\)\) #lesson-container \{\n\tpadding: 10px 0;/,
		"the first block's top row and the last block's bottom row overhang the " +
			"container, which clips them (and scrolls, for the bottom one) unless " +
			"it has a gutter",
	);
	assert.match(
		css,
		/:where\(body:not\(\.mobile-view\)\) \.block:hover \.block-tool-hover/,
		"a control that appears anywhere but on the block under the pointer is " +
			"what made a click add a block by mistake",
	);
	assert.match(
		css,
		/\.block:hover:not\(\[data-near-seam="above"\]\) > \.block-opt-above,\n\.block:hover:not\(\[data-near-seam="below"\]\) > \.block-opt-below \{\n\tdisplay: none;\n\}/,
		"only the add row on the seam nearer the pointer shows, and neither " +
			"before the pointer's half of the block is known",
	);
});

test("the hovered block learns which seam the pointer is nearer", () => {
	const listeners = {};
	const at = { x: 0, y: 0, el: null };
	const doc = {
		addEventListener: (type, fn) => (listeners[type] = fn),
		elementFromPoint: (x, y) => (x === at.x && y === at.y ? at.el : null),
	};
	const block = (top, height) => {
		const el = {
			dataset: {},
			getBoundingClientRect: () => ({ top, height }),
		};
		el.closest = (sel) => (sel === ".block" ? el : null);
		return el;
	};
	const chip = (owner) => ({ closest: () => owner });
	UIManager.trackNearSeam(doc);

	const tall = block(100, 400);
	listeners.mouseover({ target: tall, clientX: 50, clientY: 120 });
	assert.equal(tall.dataset.nearSeam, "above");
	listeners.mousemove({ target: tall, clientX: 50, clientY: 301 });
	assert.equal(tall.dataset.nearSeam, "below");

	const short = block(500, 42);
	listeners.mousemove({ target: chip(short), clientX: 600, clientY: 548 });
	assert.equal(
		short.dataset.nearSeam,
		"below",
		"the below row overhangs the next block, and the pointer on it keeps " +
			"its own block's row",
	);

	const scrolled = block(-100, 400);
	at.x = 600;
	at.y = 548;
	at.el = scrolled;
	listeners.scroll();
	assert.equal(
		scrolled.dataset.nearSeam,
		"below",
		"scrolling moves the block under a pointer that did not move",
	);
});

test("the options and the tools share the one island", () => {
	const island = renderIsland([{ type: "comment", text: "📋 x" }], 1);
	assert.deepEqual(
		island.options.map((o) => o.label),
		["Require Paste", "Pause"],
		"Pause sits rightmost, so Require Paste coming and going never moves it",
	);
	assert.deepEqual(
		renderIsland(
			[{ type: "comment", text: "📋 x", pause: false }],
			1,
		).options.map((o) => o.label),
		["Pause"],
		"Require Paste only means something while the block pauses",
	);
	assert.deepEqual(glyphs(island), CHIP);
	assert.equal(island.picker.glyph, "📋");
	const unselected = renderIsland([{ type: "comment", text: "📋 x" }], 1, {
		selected: null,
	});
	assert.deepEqual(
		unselected.options.map((o) => o.label),
		["Require Paste", "Pause"],
		"the checkboxes show whether or not the block is selected",
	);
	assert.deepEqual(
		[glyphs(unselected), ...rowGlyphs(unselected)],
		[CHIP, ABOVE, BELOW],
		"and the actions come with it",
	);
});

function fakeElement(tag) {
	const listeners = {};
	const classes = new Set();
	return {
		tagName: tag.toUpperCase(),
		nodeName: tag.toUpperCase(),
		children: [],
		dataset: {},
		classList: {
			add: (c) => classes.add(c),
			remove: (...cs) => cs.forEach((c) => classes.delete(c)),
			contains: (c) => classes.has(c),
		},
		appendChild(c) {
			this.children.push(c);
			return c;
		},
		insertBefore(c, ref) {
			const at = this.children.indexOf(ref);
			this.children.splice(at < 0 ? this.children.length : at, 0, c);
			return c;
		},
		get firstChild() {
			return this.children[0] || null;
		},
		get lastChild() {
			return this.children[this.children.length - 1] || null;
		},
		addEventListener(type, fn) {
			(listeners[type] = listeners[type] || []).push(fn);
		},
		fire(type) {
			const e = {
				stopped: false,
				stopPropagation() {
					this.stopped = true;
				},
			};
			for (const fn of listeners[type] || []) fn(e);
			return e;
		},
	};
}

test("the island is sealed like the option chip always was", () => {
	global.document = {
		createElement: fakeElement,
		createTextNode: (text) => ({ text }),
	};
	try {
		const ui = new UIManager();
		const block = fakeElement("div");
		const clicks = [];
		const island = ui.attachBlockIsland(block, {
			options: [{ label: "Pin", checked: false, onChange: () => {} }],
			tools: [
				{ glyph: "▲", title: "up", onClick: () => clicks.push("up") },
				{ glyph: "▼", title: "down", disabled: true, onClick: () => {} },
			],
		});
		assert.equal(block.children.length, 1);
		assert.equal(island.className, "block-opt");
		assert.equal(
			island.dataset.blockOpt,
			"1",
			"readCodeText skips this; without it the glyphs land in the lesson",
		);
		assert.equal(island.contentEditable, "false");
		for (const type of ["mousedown", "click", "input", "change", "keydown"]) {
			assert.equal(
				island.fire(type).stopped,
				true,
				`${type} must not reach the block: mousedown re-selects, input rewrites`,
			);
		}
		const [check, up, down] = island.children;
		assert.equal(
			check.className,
			"block-opt-check",
			"the option sits left of the picker and delete; the chip is pinned to " +
				"the right edge, so the hover tools reserve their space (see the " +
				"stylesheet test) instead of sliding the checkbox out from under " +
				"the pointer",
		);
		assert.equal(up.className, "block-tool");
		assert.equal(up.dataset.blockOpt, "1");
		up.fire("click");
		down.fire("click");
		assert.deepEqual(clicks, ["up"], "a disabled tool does nothing");
		assert.equal(
			ui.attachBlockIsland(fakeElement("div"), { tools: [] }),
			null,
			"an empty island is not attached at all",
		);
	} finally {
		delete global.document;
	}
});

test("up, delete and down are built as one column at the end of the chip", () => {
	global.document = {
		createElement: fakeElement,
		createTextNode: (text) => ({ text }),
	};
	try {
		const island = renderIsland([{ type: "comment", text: "a" }], 1);
		const ui = new UIManager();
		const chip = ui.attachBlockIsland(fakeElement("div"), {
			tools: island.tools,
		});
		const [copy, column] = chip.children;
		assert.equal(copy.textContent, "⧉");
		assert.equal(column.className, "block-tool-stack block-tool-hover");
		assert.deepEqual(
			column.children.map((b) => b.textContent),
			["▲", "🗑️", "▼"],
		);
		assert.equal(chip.children.length, 2);
	} finally {
		delete global.document;
	}
});

test("an empty block keeps its <br> after the chips, or hovering grows it", () => {
	global.document = {
		createElement: fakeElement,
		createTextNode: (text) => ({ text }),
	};
	try {
		const ui = new UIManager();
		const block = fakeElement("div");
		block.contentEditable = "true";
		const tool = [{ glyph: "x", title: "x", onClick: () => {} }];
		for (const className of ["block-opt-above", undefined, "block-opt-below"])
			ui.attachBlockIsland(block, { tools: tool, className });
		assert.deepEqual(
			block.children.map((c) => (c.tagName === "BR" ? "br" : "island")),
			["island", "island", "island", "br"],
			"an absolutely positioned chip that comes after the <br> is given a " +
				"line box of its own the moment it is displayed, so an empty note " +
				"grew by a whole line on hover — measured 41.8px to 62.8px",
		);
		ui.attachBlockIsland(block, { tools: tool, className: "again" });
		assert.equal(
			block.lastChild.tagName,
			"BR",
			"re-attaching (refreshIsland) must not put a chip after it either",
		);
	} finally {
		delete global.document;
	}
});

test("hover tools keep their room beside an option, so it never moves", () => {
	const css = read("shared/styles.css");
	assert.match(
		css,
		/\.block-opt:has\(> \.block-opt-check\) \.block-tool-hover \{\n\tdisplay: inline-block;\n\tvisibility: hidden;\n\}/,
		"the chip is anchored at the right edge, so tools that appear beside " +
			"an option that sits left of them would push it leftwards and put " +
			"the picker or delete under a pointer aimed at the checkbox",
	);
	assert.match(
		css,
		/\.block:hover \.block-tool-hover \{\n\tdisplay: inline-block;\n\tvisibility: visible;/,
	);
});

test("an inherited block has no overlay: it scrolls, and opacity already dims it", () => {
	const css = read("shared/styles.css");
	assert.match(
		css,
		/\nbody:not\(\.mobile-view\) \.block\.from-start::after \{\n\tcontent: none;\n\}/,
		"an expanded start file scrolls, and an inset: 0 overlay covers only " +
			"its first screenful, so its edge shows when scrolling down",
	);
	assert.match(css, /\n\.block\.from-start \{\n\topacity: 0\.6;/);
	assert.match(
		css,
		/\n\.block\.from-start\.snippet-block:not\(\.collapsed\) \{\n\topacity: 0\.85;[\s\S]*?overflow-y: auto;/,
	);
});

test("every type is offered, always: there are no modes any more", () => {
	assert.deepEqual(
		typeChoices().map((c) => c.type),
		["code", "note", "question", "image", "web", "snippet", "go-to"],
	);
	assert.deepEqual(
		addChoices().map((c) => c.type),
		typeChoices().map((c) => c.type),
		"every type is offered between blocks, in the picker's order",
	);
	assert.deepEqual(
		addChoices().map((c) => c.storedType),
		["code", "comment", "comment", "comment", "comment", "comment", "go-to"],
	);
	assert.deepEqual(
		addChoices().map((c) => c.initialText),
		[undefined, undefined, "❓ ", "🖼️ ", "🌐 ", "📋 ", "MAIN"],
		"a new question or snippet starts with its own prefix, so it is one",
	);
});

test("the picker shows the block's own type as its glyph", () => {
	const lm = manager([
		{ type: "comment", text: "📋 x" },
		{ type: "go-to", target: "MAIN" },
	]);
	const renderer = new LessonRenderer(lm, {}, {});
	assert.equal(renderer._typePicker(lm.data[1], 1, false).glyph, "📋");
	assert.equal(renderer._typePicker(lm.data[2], 2, false).glyph, "➡️");
	assert.equal(
		renderer._typePicker(lm.data[1], 1, true).disabled,
		true,
		"while auto-typing, a press starts the auto-run; the symbol must not open a menu then",
	);
});

test("the new controls wear the Settings colours", () => {
	const { buildSettingsCSS } = require("../src/shared/blocks");
	const SettingsManager = require("../src/main/settings-manager");
	const s = new SettingsManager().defaultSettings;
	const css = buildSettingsCSS(s);
	const rule = (sel) => {
		const at = css.indexOf(sel);
		assert.ok(at >= 0, `${sel} is not themed`);
		return css.slice(at, css.indexOf("}", at));
	};
	assert.match(
		rule('.type-option[data-value="question"]'),
		new RegExp(s.colors.questionColor),
	);
	assert.match(
		rule('.type-option[data-value="snippet"]'),
		new RegExp(s.colors.snippetColor),
	);
	const add = (type) => rule(`.block-tool-add[data-add-type="${type}"]`);
	const expected = {
		note: s.colors.noteColor,
		code: s.colors.codeColor,
		question: s.colors.questionColor,
		image: s.colors.imageColor,
		web: s.colors.imageColor,
		snippet: s.colors.snippetColor,
		"go-to": s.colors.goToColor,
	};
	for (const [type, color] of Object.entries(expected)) {
		assert.match(
			add(type),
			new RegExp(color),
			`${type} button wears its colour`,
		);
	}
	assert.match(add("go-to"), new RegExp(s.colors.goToTextColor));
	assert.ok(
		css.includes(
			'.block-tool-add[data-add-type="note"]:hover:not(:disabled)',
		),
		"the generic hover would replace the colour with translucent black",
	);
});

function sidebarFor({ blocks, selected, expanded = [], startShown = true }) {
	const calls = [];
	const lm = manager(blocks);
	const renderer = new LessonRenderer(
		lm,
		{
			getSelectedBlockIndex: () => selected,
			setSidebarEnabled: (enabled, format) => calls.push([enabled, format]),
		},
		{},
	);
	for (const i of expanded) renderer.expandedStartFiles.add(i);
	renderer.startCollapsed = !startShown;
	renderer._syncSidebar();
	return calls;
}

test("the sidebar tools are enabled only while a code block is selected", () => {
	const code = { type: "code", text: "x" };
	const note = { type: "comment", text: "n" };
	assert.deepEqual(sidebarFor({ blocks: [code], selected: 1 }), [
		[true, true],
	]);
	assert.deepEqual(
		sidebarFor({ blocks: [note], selected: 1 }),
		[[false, false]],
		"a note has no keystrokes to insert into",
	);
	assert.deepEqual(sidebarFor({ blocks: [code], selected: null }), [
		[false, false],
	]);
});

test("an open start file keeps the keys, but not format", () => {
	const start = { type: "comment", text: "📋 a\n\tb", fromStart: true };
	assert.deepEqual(
		sidebarFor({ blocks: [start], selected: null, expanded: [1] }),
		[[true, false]],
		"a start file is only ever given anchors, through the ⚓ key",
	);
	assert.deepEqual(
		sidebarFor({
			blocks: [start],
			selected: null,
			expanded: [1],
			startShown: false,
		}),
		[[false, false]],
		"a start file hidden inside a collapsed Starting Code section is not open",
	);
});

test("a structural edit closes the typing burst before saving undo", () => {
	const lm = manager([
		{ type: "comment", text: "a" },
		{ type: "comment", text: "b" },
	]);
	const order = [];
	const renderer = {
		render: () => {},
		endEditBurst: () => order.push("end-burst"),
	};
	const undo = { saveState: (label) => order.push(label) };
	const ui = {
		getSelectedBlockIndex: () => 1,
		selectBlock: () => {},
		deselectBlock: () => {},
	};
	const editor = new BlockEditor(lm, ui, renderer, undo);
	editor.focusNewBlock = () => {};
	editor.moveBlocks([1], 1);
	editor.setType(1, "question");
	editor.addBlock("comment", null, 1);
	editor.removeBlocks([1]);
	assert.deepEqual(
		order,
		[
			"end-burst",
			"move-block",
			"end-burst",
			"change-block-type",
			"end-burst",
			"add-comment-block",
			"end-burst",
			"remove-block",
		],
		"a pending edit snapshot that fires after a move lands on top of the " +
			"move's own, and undo then needs two presses",
	);
});

test("opening a plan forgets the old plan's selection and expansions", () => {
	const calls = [];
	const renderer = new LessonRenderer(
		{},
		{
			getSelectedBlockIndex: () => 5,
			deselectBlock: () => calls.push("deselect"),
		},
		{},
	);
	renderer.expandedStartFiles.add(2);
	renderer.startCollapsed = false;
	renderer.lastEditedBlockIndex = 5;
	renderer.resetView();
	assert.equal(
		renderer.startCollapsed,
		true,
		"every plan opens with its Starting Code folded away",
	);
	assert.deepEqual(
		calls,
		["deselect"],
		"index 5 of the old plan is some unrelated block of the new one, and " +
			"it would render selected, tools and all",
	);
	assert.equal(renderer.expandedStartFiles.size, 0);
	assert.equal(renderer.lastEditedBlockIndex, null);
});

test("a renamed colour keeps the value the teacher chose", () => {
	const { migrateColors } = require("../src/main/settings-manager.js");
	const migrated = migrateColors({
		commentNormal: "#ffe08a",
		questionCommentColor: "#f0f",
		codeInsertBlockColor: "#eee",
		commentActive: "#0f0",
		commentActiveText: "#000",
		commentSelected: "#ccc",
		codeBlockColor: "#fff",
		imageBlockColor: "#00f",
		moveToBlockColor: "#444",
		moveToTextColor: "#fff",
		cursor: "#f00",
	});
	assert.deepEqual(migrated, {
		noteColor: "#ffe08a",
		questionColor: "#f0f",
		snippetColor: "#eee",
		activeBlockColor: "#0f0",
		activeBlockTextColor: "#000",
		selectedBlockColor: "#ccc",
		codeColor: "#fff",
		imageColor: "#00f",
		goToColor: "#444",
		goToTextColor: "#fff",
		cursor: "#f00",
	});
});

test("every renamed colour maps onto a key the schema still has", () => {
	const { RENAMED_COLORS } = require("../src/main/settings-manager.js");
	const { COLOR_SETTINGS } = require("../src/shared/settings-schema.js");
	const keys = COLOR_SETTINGS.map((c) => c.key);
	for (const [was, now] of Object.entries(RENAMED_COLORS)) {
		assert.ok(
			keys.includes(now),
			`${was} migrates to ${now}, which is not a setting any more`,
		);
		assert.equal(
			keys.includes(was),
			false,
			`${was} is both renamed and still in the schema`,
		);
	}
});

test("migration is idempotent and never overwrites a new value", () => {
	const { migrateColors } = require("../src/main/settings-manager.js");
	const once = migrateColors({ commentNormal: "#aaa" });
	assert.deepEqual(migrateColors(once), once);
	assert.deepEqual(
		migrateColors({ commentNormal: "#aaa", noteColor: "#bbb" }),
		{ noteColor: "#bbb" },
		"a file written by the new build wins over its own legacy key",
	);
	assert.deepEqual(migrateColors(undefined), {});
});

test("an empty editable block keeps a place to type when it gets tools", () => {
	global.document = {
		createElement: fakeElement,
		createTextNode: (text) => ({ text }),
	};
	try {
		const ui = new UIManager();
		const tools = [{ glyph: "✕", title: "x", onClick: () => {} }];

		const empty = fakeElement("div");
		empty.contentEditable = "true";
		ui.attachBlockIsland(empty, { tools });
		assert.equal(
			empty.lastChild.tagName,
			"BR",
			"Chromium refuses to type into an editable whose only child cannot " +
				"be edited, so the block needs its placeholder br — after the chips, " +
				"because a chip that follows it opens a line of its own on hover",
		);
		assert.equal(empty.children[0].className, "block-opt");

		const written = fakeElement("div");
		written.contentEditable = "true";
		written.appendChild({ nodeName: "#text" });
		ui.attachBlockIsland(written, { tools });
		assert.equal(
			written.children.filter((c) => c.tagName === "BR").length,
			0,
			"a block with text already has somewhere to put the caret",
		);

		const readOnly = fakeElement("div");
		readOnly.contentEditable = "false";
		ui.attachBlockIsland(readOnly, { tools });
		assert.equal(
			readOnly.children.filter((c) => c.tagName === "BR").length,
			0,
			"a go-to is not editable, so a br would just be stray markup",
		);
	} finally {
		delete global.document;
	}
});

test("an unselected code block gets the same one-click actions", () => {
	global.document = {
		createElement: fakeElement,
		createTextNode: (text) => ({ text }),
	};
	try {
		const lm = manager([{ type: "code", text: "ab" }]);
		const islands = [];
		const renderer = new LessonRenderer(
			lm,
			{
				isActive: () => false,
				getSelectedBlockIndex: () => null,
				attachBlockIsland: (el, island) => islands.push(island),
				attachTypePicker: () => {},
			},
			{},
		);
		const blockDiv = fakeElement("div");
		renderer.renderCodeBlock({
			blockDiv,
			block: lm.data[1],
			blockIdx: 1,
			isAutoTypingActive: false,
			stepIndex: 0,
			steps: [],
		});
		assert.deepEqual(
			islands.map((i) => i.tools.map((t) => t.glyph)),
			[ABOVE, CHIP, BELOW],
			"a code block is rendered as characters until selected, and that " +
				"path used to attach no island at all, so hovering it showed nothing",
		);
	} finally {
		delete global.document;
	}
});

test("a hovered block outranks a selected one, and the sidebar outranks both", () => {
	const css = read("shared/styles.css");
	const z = (re) => Number(re.exec(css)[1]);
	const selected = z(/\n\.block\.selected \{\n\tz-index: (\d+);/);
	const hovered = z(/\n\.block:hover \{\n\tz-index: (\d+);/);
	const sidebar = z(/\n\.sidebar \{[^}]*?z-index: (\d+);/);
	const chip = z(/\n\.block-opt \{[^}]*?z-index: (\d+);/);
	assert.ok(
		selected > chip,
		"a block that is not hovered is no stacking context, so its own chip " +
			"sits in the root and a lifted block has to outrank it",
	);
	assert.ok(
		hovered > selected,
		"at equal z-index the block later in the document wins, so a selected " +
			"neighbour below slices the hovered block's bottom chips",
	);
	assert.ok(sidebar > hovered, "the fixed sidebar stays above a lifted block");
});

test("z-index is never animated on a support block", () => {
	const css = read("shared/styles.css");
	const rule = /\.go-to-block \{[^}]*?transition:([^;]*);/.exec(css);
	assert.ok(rule, "the support blocks share one transition");
	assert.match(
		rule[1],
		/z-index 0s/,
		"with transition: all the hover z-index lags by a beat, and for that " +
			"beat a neighbour paints over the chips",
	);
});

test("a collapsed snippet clips its text sideways but not its chips vertically", () => {
	const css = read("shared/styles.css");
	const rule = /\.snippet-block\.collapsed \{([^}]*)\}/.exec(css)[1];
	assert.equal(
		/overflow:\s*hidden/.test(rule),
		false,
		"overflow: hidden cuts the half of each chip row that overhangs the block",
	);
	assert.match(rule, /overflow-x:\s*clip/);
	assert.match(rule, /overflow-y:\s*visible/);
	assert.match(rule, /text-overflow:\s*ellipsis/);
});
