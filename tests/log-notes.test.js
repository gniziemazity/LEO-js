"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadModule, fakeIpcRenderer } = require("./helpers/load-module.js");

const element = () => ({
	innerText: "",
	title: "",
	classList: { add() {}, remove() {} },
	scrollIntoView() {},
});

const block = (fields) => ({
	type: "block",
	globalIndex: 0,
	element: element(),
	...fields,
});

function logFor(step) {
	const ipc = fakeIpcRenderer({ invoke: async () => ({}) });
	const CursorManager = loadModule("src/renderer/cursor-manager.js", {
		electron: ipc.stub,
	});
	const logged = [];
	const cm = new CursorManager(
		{ updateProgressBar() {} },
		{ addEntry: (entry) => logged.push(entry) },
	);
	cm.setExecutionSteps([step]);
	cm.updateCursor();
	cm.updateCursor();
	return logged;
}

test("a note, a question, an image and a web page are logged once, as the cursor arrives", () => {
	assert.deepEqual(logFor(block({ text: "Explain the loop" })), [
		{ note: "Explain the loop", note_kind: "note" },
	]);
	assert.deepEqual(logFor(block({ text: "❓ Why? a) yes b) no" })), [
		{ note: "Why? a) yes b) no", note_kind: "question" },
	]);
	assert.deepEqual(logFor(block({ text: "🖼️ flex.webp" })), [
		{ note: "flex.webp", note_kind: "image" },
	]);
	assert.deepEqual(
		logFor(block({ text: "🌐 https://visualgo.net/en/sorting" })),
		[{ note: "https://visualgo.net/en/sorting", note_kind: "web" }],
	);
});

test("a pinned image or web page says so in its note, so a replay keeps it open", () => {
	assert.deepEqual(logFor(block({ text: "🖼️ flex.webp", pin: true })), [
		{ note: "flex.webp", note_kind: "image", pin: true },
	]);
	assert.deepEqual(logFor(block({ text: "🌐 https://a.dev", pin: true })), [
		{ note: "https://a.dev", note_kind: "web", pin: true },
	]);
	assert.deepEqual(
		logFor(block({ text: "not media", pin: true })),
		[{ note: "not media", note_kind: "note" }],
		"pin only means something on a window",
	);
});

test("a go-to logs its note before its move, so a replay can pause before the jump", () => {
	assert.deepEqual(
		logFor(
			block({
				blockType: "go-to",
				target: "⚓3⚓",
				note: "back to the loop",
			}),
		),
		[
			{ note: "Go to ⚓3⚓: back to the loop", note_kind: "go-to" },
			{ move_to: "⚓3⚓" },
		],
	);
});

test("an empty note and a snippet log no note", () => {
	assert.deepEqual(logFor(block({ text: "" })), []);
	assert.deepEqual(
		logFor(block({ text: "📋 let x = 1;" })).filter((e) => e.note != null),
		[],
	);
});

function lesson(steps) {
	const ipc = fakeIpcRenderer({ invoke: async () => ({}) });
	const CursorManager = loadModule("src/renderer/cursor-manager.js", {
		electron: ipc.stub,
	});
	const logged = [];
	const popups = [];
	const cm = new CursorManager(
		{ updateProgressBar() {} },
		{ addEntry: (entry) => logged.push(entry) },
	);
	cm.onEnterSnippetBlock = (p) => popups.push(p.text);
	cm.setExecutionSteps(
		steps.map((s, i) => ({ element: element(), globalIndex: i, ...s })),
	);
	return { cm, logged, popups, ipc };
}

const char = (c) => ({ type: "char", char: c });
const SKIPPED = { type: "block", text: "📋 </div>", pause: false };

test("a snippet without Pause is logged as it is passed, and opens nothing", () => {
	const { cm, logged, popups, ipc } = lesson([
		char("a"),
		{ type: "block", blockType: "code" },
		SKIPPED,
		char("b"),
	]);
	cm.updateCursor();
	cm.advanceCursor();
	cm.advanceCursor();
	assert.equal(
		cm.getCurrentStep(),
		3,
		"the cursor lands on the next character",
	);
	assert.deepEqual(logged, [{ char: "a" }, { code_insert: "</div>" }]);
	assert.deepEqual(popups, [], "no popup, so nothing pauses auto-typing");
	assert.equal(
		ipc.channels().filter((c) => c === "type-character").length,
		1,
		"and nothing is typed for it",
	);
	cm.advanceCursor();
	assert.deepEqual(logged.at(-1), { char: "b" });
});

test("stepping back crosses an unpaused snippet, and passing it again logs it again", () => {
	const { cm, logged } = lesson([
		char("a"),
		{ type: "block", blockType: "code" },
		SKIPPED,
		char("b"),
	]);
	cm.updateCursor();
	cm.advanceCursor();
	cm.advanceCursor();
	assert.equal(cm.getCurrentStep(), 3);
	cm.stepBackward();
	assert.equal(
		cm.getCurrentStep(),
		1,
		"a step that only passes silently would otherwise put the cursor straight back",
	);
	cm.stepForward();
	assert.equal(cm.getCurrentStep(), 3);
	assert.deepEqual(
		logged.filter((e) => e.code_insert),
		[{ code_insert: "</div>" }, { code_insert: "</div>" }],
	);
});

test("a snippet with Pause still stops with its popup", () => {
	const { cm, popups } = lesson([
		{ type: "block", text: "📋 </div>", pause: true },
		char("b"),
	]);
	cm.updateCursor();
	assert.deepEqual(popups, ["</div>"]);
	assert.equal(cm.getCurrentStep(), 0);
});
