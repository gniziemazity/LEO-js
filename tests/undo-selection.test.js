"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

const UIManager = require("../src/renderer/ui-manager");
const LessonManager = require("../src/renderer/lesson-manager");
const BlockEditor = require("../src/renderer/block-editor");
const UndoManager = require("../src/renderer/undo-manager");

function setup(names) {
	const lm = new LessonManager();
	lm.data = [
		{ type: "include" },
		...names.map((text) => ({ type: "comment", text })),
	];
	lm.markAsChanged = () => {};
	const ui = new UIManager();
	ui.refocusBlock = () => {};
	ui.setHasCopiedBlock = () => {};
	const undo = new UndoManager(lm, ui);
	const renderer = { render() {}, endEditBurst() {} };
	const editor = new BlockEditor(lm, ui, renderer, undo);
	return { lm, ui, undo, editor };
}

const selectedText = ({ lm, ui }) => lm.data[ui.getSelectedBlockIndex()].text;

test("undoing three blocks added below a selected block selects it again", () => {
	const e = setup(["a", "b", "c"]);
	e.ui.selectBlock(2);
	for (const text of ["x", "y", "z"]) e.editor.addBlock("comment", text, 2);
	assert.equal(selectedText(e), "z");

	e.undo.undo();
	assert.equal(selectedText(e), "y");
	e.undo.undo();
	assert.equal(selectedText(e), "x");
	e.undo.undo();
	assert.deepEqual(
		e.lm.data.slice(1).map((b) => b.text),
		["a", "b", "c"],
	);
	assert.equal(selectedText(e), "b", "the selection slid onto the next block");
	assert.deepEqual(e.ui.getSelectedBlockIndices(), [2]);
});

test("adding below the newest block each time also undoes back to the first", () => {
	const e = setup(["a", "b", "c"]);
	e.ui.selectBlock(2);
	for (const text of ["x", "y", "z"]) e.editor.addBlock("comment", text);
	for (let i = 0; i < 3; i++) e.undo.undo();
	assert.equal(selectedText(e), "b");
});

test("redo brings back the selection the undo left", () => {
	const e = setup(["a", "b", "c"]);
	e.ui.selectBlock(2);
	e.editor.addBlock("comment", "x", 2);
	e.undo.undo();
	assert.equal(selectedText(e), "b");
	e.undo.redo();
	assert.equal(selectedText(e), "x");
});

test("undoing a group delete selects the whole group again", () => {
	const e = setup(["a", "b", "c", "d"]);
	e.ui.selectBlock(2);
	e.ui.toggleInSelection(4);
	e.editor.removeBlocks(e.ui.getSelectedBlockIndices());
	e.undo.undo();
	assert.deepEqual(e.ui.getSelectedBlockIndices(), [2, 4]);
	assert.equal(selectedText(e), "d");
});

test("undo with nothing selected at the snapshot clears the selection", () => {
	const e = setup(["a", "b"]);
	e.editor.addBlock("comment", "x", 1);
	assert.equal(selectedText(e), "x");
	e.undo.undo();
	assert.equal(e.ui.getSelectedBlockIndex(), null);
	assert.deepEqual(e.ui.getSelectedBlockIndices(), []);
});
