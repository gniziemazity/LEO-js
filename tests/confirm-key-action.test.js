"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadModule } = require("./helpers/load-module");

const MAIN = path.resolve(__dirname, "..", "src/main");

function harness(settings = {}, { oneStep = false } = {}) {
	const events = [];
	let clip = "";
	let confirmKey = null;
	let pasteKey = null;
	const popups = loadModule("src/main/popups.js", {
		electron: {
			clipboard: {
				readText: () => clip,
				writeText: (t) => (clip = t),
			},
		},
		"@computer-use/nut-js": {
			keyboard: {
				type: async (...keys) => events.push(["keys", keys, clip]),
			},
			Key: { LeftControl: "Ctrl", LeftCmd: "Cmd", V: "V", Enter: "Enter" },
		},
		"./context": {
			settingsManager: { get: (key) => settings[key] },
			broadcastServer: new Proxy(
				{},
				{
					get:
						(_, name) =>
						(...args) =>
							events.push([name, ...args]),
				},
			),
			hotkeyManager: {
				registerConfirmPopup: (cb, onPaste) => {
					confirmKey = cb;
					pasteKey = onPaste;
				},
				unregisterConfirmPopup: () => {
					confirmKey = null;
					pasteKey = null;
				},
				unregisterPasteKey: () => {
					if (pasteKey) events.push(["paste-key-released"]);
					pasteKey = null;
				},
				releaseAutoTypingHotkeysFor: (ch) => {
					events.push(["released", ch]);
					return [];
				},
				restoreAutoTypingHotkeys() {},
			},
			keyboardHandler: {
				canTypeInOneStep: () => oneStep,
				typeInOneStep: (ch) => events.push(["one-step", ch]),
			},
		},
		"./state": {
			pause() {},
			unpause() {},
			send: (ch) => events.push(["send", ch]),
			isActive: true,
		},
		"./remote-input": { warnRemoteInput() {} },
	});
	return {
		popups,
		events,
		press: () => confirmKey(),
		pasteKey: () => pasteKey,
		sends: () => events.filter((e) => e[0] === "send").map((e) => e[1]),
		keys: () => events.filter((e) => e[0] === "keys"),
	};
}

test("Ctrl+Enter on a snippet with Paste pastes it, then carries on", async () => {
	const h = harness();
	h.popups.enterPopup("snippet", { text: "let a;", paste: true });
	await h.press();

	assert.deepEqual(
		h.keys(),
		[["keys", ["Ctrl", "V"], "let a;"]],
		"the snippet, not what was copied before, is on the clipboard at the press",
	);
	assert.deepEqual(h.sends(), ["snippet-confirmed"]);
	assert.equal(h.popups.openPopupType(), null);
});

test("Ctrl+V on a snippet with Paste pastes it once and carries on", async () => {
	const h = harness();
	h.popups.enterPopup("snippet", { text: "let a;", paste: true });
	await h.pasteKey()();

	assert.deepEqual(
		h.events
			.filter((e) => e[0] === "paste-key-released" || e[0] === "keys")
			.map((e) => e[0]),
		["paste-key-released", "keys"],
		"LEO's own Ctrl+V would be swallowed by the key it is answering",
	);
	assert.deepEqual(h.keys(), [["keys", ["Ctrl", "V"], "let a;"]]);
	assert.deepEqual(h.sends(), ["snippet-confirmed"]);
	assert.equal(h.pasteKey(), null);
});

test("Ctrl+V is left to the editor unless a snippet needs pasting", () => {
	for (const [type, payload] of [
		["snippet", { text: "let a;", paste: false }],
		["go-to", { mode: "main", target: "MAIN" }],
		["note", {}],
	]) {
		const h = harness();
		h.popups.enterPopup(type, payload);
		assert.equal(h.pasteKey(), null, type);
	}
});

test("the paste settles before the clipboard is handed back", async () => {
	const h = harness();
	h.popups.enterPopup("snippet", { text: "let a;", paste: true });
	const started = Date.now();
	await h.press();
	assert.ok(
		Date.now() - started >= 250,
		"restoring the old clipboard straight after Ctrl+V lets the editor " +
			"read the old text instead of the snippet",
	);
});

test("Ctrl+Enter on a log-only snippet just confirms it", () => {
	const h = harness();
	h.popups.enterPopup("snippet", { text: "let a;", paste: false });
	h.press();
	assert.deepEqual(h.keys(), [], "nothing was held, so nothing is pasted");
	assert.deepEqual(h.sends(), ["snippet-confirmed"]);
});

test("the phone's Paste closes the popup the same way", async () => {
	const h = harness();
	h.popups.enterPopup("snippet", { text: "x", paste: true });
	await h.popups.pasteAndConfirm();
	assert.equal(h.keys().length, 1);
	assert.deepEqual(h.sends(), ["snippet-confirmed"]);

	await h.popups.pasteAndConfirm();
	assert.equal(h.keys().length, 1, "no popup, no paste");
});

test("a popup that changed while the paste settled is left alone", async () => {
	const h = harness();
	h.popups.enterPopup("snippet", { text: "x", paste: true });
	const pending = h.popups.pasteAndConfirm();
	h.popups.endPopup("snippet");
	h.popups.enterPopup("snippet", { text: "y", paste: true });
	await pending;
	assert.deepEqual(h.sends(), [], "the next snippet is not confirmed unseen");
	assert.equal(h.popups.openPopupType(), "snippet");
});

test("Ctrl+Enter on a go-to that creates a file starts typing its name", async () => {
	const h = harness();
	const progress = [];
	h.popups.setNameProgressHandler((p) => progress.push(p));
	h.popups.enterPopup("go-to", {
		mode: "file",
		target: "app.js",
		typeName: true,
	});
	h.press();
	assert.equal(h.popups.hasPendingName(), true, "same as pressing Type name");
	assert.deepEqual(h.sends(), [], "and it does not skip the name");
	assert.deepEqual(
		h.keys(),
		[],
		"nothing is typed while Ctrl is still held down",
	);
	assert.deepEqual(
		progress,
		[{ target: "app.js", typed: 0 }],
		"both surfaces start showing the name's progress",
	);

	await h.popups.typeNextNameChar();
	h.press();
	assert.equal(h.popups.hasPendingName(), true);
	assert.deepEqual(h.sends(), [], "a second press neither restarts nor skips");

	for (let i = 1; i < "app.js".length; i++) await h.popups.typeNextNameChar();
	assert.deepEqual(
		h.sends(),
		["go-to-confirmed"],
		"the auto-typing keys finish the name, and the last one confirms",
	);
});

const armName = (h) => {
	h.popups.enterPopup("go-to", {
		mode: "file",
		target: "app.js",
		typeName: true,
	});
	h.press();
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = async (done) => {
	for (let i = 0; i < 500 && !done(); i++) {
		await new Promise((r) => setTimeout(r, 1));
	}
};

test("in Single Key mode each auto-typing key types one letter of the name", async () => {
	const h = harness({ hotkeyMode: "single-key", autoRunSpeed: 1 });
	armName(h);
	h.popups.typeNameOnKey();
	await pause(30);
	assert.deepEqual(
		h.keys().map((k) => k[1][0]),
		["a"],
	);
	assert.equal(h.popups.openPopupType(), "go-to");
});

test("in Auto-Run mode one key types the whole name, Enter, and confirms", async () => {
	const h = harness({ hotkeyMode: "auto-run", autoRunSpeed: 1 });
	armName(h);
	h.popups.typeNameOnKey();
	h.popups.typeNameOnKey();
	await settle(() => h.popups.openPopupType() === null);
	assert.deepEqual(
		h.keys().map((k) => k[1][0]),
		["a", "p", "p", ".", "j", "s", "Enter"],
		"a second press during the run neither restarts nor doubles it",
	);
	assert.deepEqual(h.sends(), ["go-to-confirmed"]);
});

test("closing the go-to stops a name that is running", async () => {
	const h = harness({ hotkeyMode: "auto-run", autoRunSpeed: 1 });
	armName(h);
	h.popups.typeNameOnKey();
	h.popups.endPopup("go-to");
	await pause(30);
	assert.deepEqual(
		h.keys().map((k) => k[1][0]),
		["a"],
		"the letter already on its way, and nothing after it",
	);
	assert.deepEqual(h.sends(), []);
});

test("Ctrl+Left/Right move within a name being typed, never out of the go-to", async () => {
	const h = harness();
	const progress = [];
	h.popups.setNameProgressHandler((p) => progress.push(p.typed));
	assert.equal(h.popups.stepGoToName(-1), false, "no popup: the plan steps");

	h.popups.enterPopup("go-to", {
		mode: "file",
		target: "app.js",
		typeName: true,
	});
	assert.equal(
		h.popups.stepGoToName(-1),
		false,
		"a name that is only offered, not being typed, leaves the step to the plan",
	);

	h.press();
	await h.popups.typeNextNameChar();
	await h.popups.typeNextNameChar();
	assert.deepEqual(progress, [0, 1, 2]);

	assert.equal(h.popups.stepGoToName(-1), true);
	assert.equal(progress.at(-1), 1, "back one letter");
	h.popups.stepGoToName(-1);
	h.popups.stepGoToName(-1);
	assert.equal(progress.at(-1), 0, "and never before the first");
	assert.equal(h.popups.openPopupType(), "go-to", "still in the go-to");

	await h.popups.typeNextNameChar();
	assert.deepEqual(
		h.keys().map((k) => k[1][0]),
		["a", "p", "a"],
		"the next key types from where the name now stands",
	);
	assert.deepEqual(h.keys().at(-1)[1], ["a"]);

	for (let i = 0; i < 10; i++) h.popups.stepGoToName(1);
	assert.equal(
		progress.at(-1),
		"app.js".length - 1,
		"never past the last letter: typing that one is what finishes the name",
	);
	assert.deepEqual(h.sends(), []);

	await h.popups.typeNextNameChar();
	assert.deepEqual(
		h
			.keys()
			.slice(-2)
			.map((k) => k[1][0]),
		["s", "Enter"],
	);
	assert.deepEqual(h.sends(), ["go-to-confirmed"]);
	assert.equal(h.popups.stepGoToName(1), false, "done: the plan steps again");
});

test("where a key and its hotkey change go out in one step, the name is typed that way", async () => {
	const h = harness({}, { oneStep: true });
	armName(h);
	for (let i = 0; i < "app.js".length; i++) await h.popups.typeNextNameChar();

	assert.deepEqual(
		h.events.filter((e) => e[0] === "one-step").map((e) => e[1]),
		["a", "p", "p", ".", "j", "s"],
		"every letter goes through the keyboard handler's one-step path",
	);
	assert.deepEqual(
		h.events.filter((e) => e[0] === "released"),
		[],
		"which releases the letter itself: a second release here would reopen the gap",
	);
	assert.deepEqual(
		h.keys().map((k) => k[1][0]),
		["Enter"],
		"only the closing Enter still goes through nut-js",
	);
	assert.deepEqual(h.sends(), ["go-to-confirmed"]);
});

test("elsewhere the name still releases its letter around an awaited keystroke", async () => {
	const h = harness();
	armName(h);
	await h.popups.typeNextNameChar();
	assert.deepEqual(
		h.events
			.filter((e) => e[0] === "released" || e[0] === "keys")
			.map((e) => e[0]),
		["released", "keys"],
	);
	assert.deepEqual(
		h.events.filter((e) => e[0] === "one-step"),
		[],
	);
});

test("Ctrl+Enter on any other go-to is OK", () => {
	for (const payload of [
		{ mode: "file", target: "app.js", typeName: false },
		{ mode: "anchor", target: "⚓3⚓", typeName: true },
		{ mode: "main", target: "MAIN" },
	]) {
		const h = harness();
		h.popups.enterPopup("go-to", payload);
		h.press();
		assert.deepEqual(h.sends(), ["go-to-confirmed"], JSON.stringify(payload));
	}
});

test("Ctrl+Enter on a note, image or web page is OK", () => {
	for (const type of ["note", "image", "web"]) {
		const h = harness();
		h.popups.enterPopup(type, {});
		h.press();
		assert.deepEqual(h.sends(), [`${type}-confirmed`]);
	}
});
