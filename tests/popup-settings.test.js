"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadModule, fakeIpcRenderer } = require("./helpers/load-module");

function hostPopups(settings = {}) {
	const events = [];
	const paused = new Set();
	let clip = "previous";
	let confirmKey = null;
	const popups = loadModule("src/main/popups.js", {
		electron: {
			clipboard: { readText: () => clip, writeText: (t) => (clip = t) },
		},
		"@computer-use/nut-js": { keyboard: { type: async () => {} }, Key: {} },
		"./context": {
			settingsManager: { get: (key) => settings[key] },
			broadcastServer: new Proxy(
				{},
				{ get: (_, name) => () => events.push(name) },
			),
			hotkeyManager: {
				registerConfirmPopup: (cb) => (confirmKey = cb),
				unregisterConfirmPopup: () => (confirmKey = null),
				unregisterPasteKey() {},
			},
			keyboardHandler: {},
		},
		"./state": {
			pause: (r) => paused.add(r),
			unpause: (r) => paused.delete(r),
			send() {},
			isActive: true,
		},
		"./remote-input": { warnRemoteInput() {} },
	});
	return {
		popups,
		events,
		paused,
		clip: () => clip,
		keyArmed: () => confirmKey !== null,
	};
}

const SNIPPET = { text: "const x = 1;", paste: true };

test("with Pause at popups off the popup shows but the keys keep working", () => {
	const h = hostPopups({ pauseAtPopups: false });
	h.popups.enterPopup("note", { text: "Say why" });
	assert.deepEqual(h.events, ["broadcastNoteStarted"]);
	assert.equal(h.paused.size, 0, "the next auto-typing key must get through");
	assert.ok(h.keyArmed(), "Ctrl+Enter still does the popup's action");
});

test("with Show popups off nothing reaches the phone and nothing pauses", () => {
	const h = hostPopups({ showPopups: false, pauseAtPopups: true });
	h.popups.enterPopup("snippet", SNIPPET);
	assert.deepEqual(h.events, []);
	assert.equal(h.paused.size, 0);
	assert.equal(h.clip(), SNIPPET.text, "Ctrl+V still pastes the snippet");
	assert.ok(h.keyArmed());

	h.popups.endPopup("snippet");
	assert.deepEqual(h.events, [], "no ended message for a popup never shown");
	assert.equal(h.clip(), "previous");
});

test("a popup shown before the setting changed is still closed on the phone", () => {
	const settings = {};
	const h = hostPopups(settings);
	h.popups.enterPopup("go-to", { target: "MAIN" });
	settings.showPopups = false;
	h.popups.endPopup("go-to");
	assert.deepEqual(h.events, ["broadcastGoToStarted", "broadcastGoToEnded"]);
});

test("moving on to a popup of the same type follows the setting as it is now", () => {
	const settings = {};
	const h = hostPopups(settings);
	h.popups.enterPopup("note", { text: "A" });
	settings.showPopups = false;
	h.popups.enterPopup("note", { text: "B" });
	assert.deepEqual(h.events, ["broadcastNoteStarted", "broadcastNoteEnded"]);
	assert.equal(h.paused.size, 0, "A's pause must not outlive A");
});

function cursor(pauses) {
	const ipc = fakeIpcRenderer({ invoke: async () => ({ autoRunSpeed: 10 }) });
	const CursorManager = loadModule("src/renderer/cursor-manager.js", {
		electron: ipc.stub,
	});
	const cm = new CursorManager({ updateProgressBar() {} }, { addEntry() {} });
	cm.pausesAtPopups = () => pauses;
	return { cm, channels: ipc.channels, sent: ipc.sent };
}

const element = () => ({
	classList: { add() {}, remove() {} },
	scrollIntoView() {},
	dataset: {},
});
const block = (text, extra) => ({
	type: "block",
	text,
	element: element(),
	...extra,
});
const char = (c) => ({ type: "char", char: c, element: element() });

const POPUPS = [
	["note", block("Remember this"), "close-note-popup"],
	["question", block("❓ Why?"), "close-question-window"],
];

function steps(popup) {
	return [popup, char("x"), char("y")].map((s, i) => ({
		...s,
		globalIndex: i,
	}));
}

for (const [type, step, closeChannel] of POPUPS) {
	test(`Auto-Run without pausing: a key on a ${type} only closes it`, async () => {
		const { cm, channels } = cursor(false);
		cm.setExecutionSteps(steps(step));
		cm.updateCursor();
		await cm.startAutoRun();
		assert.equal(cm.currentStepIndex, 1, "the block is passed");
		assert.ok(channels().includes(closeChannel), "its popup is closed");
		assert.ok(channels().includes("auto-run-complete"));
		assert.ok(
			!channels().includes("start-auto-run-block"),
			"like the ✕, it does not also run the next block",
		);
	});
}
