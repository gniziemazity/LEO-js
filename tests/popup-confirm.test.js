"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { loadModule } = require("./helpers/load-module");

const MAIN = path.resolve(__dirname, "..", "src/main");
const state = require(path.join(MAIN, "state.js"));

function harness(hotkeys, { active = true } = {}) {
	state.isActive = active;
	const registered = new Map();
	const globalShortcut = {
		register: (accel, cb) => {
			registered.set(accel, cb);
			return true;
		},
		unregister: (accel) => registered.delete(accel),
		unregisterAll: () => registered.clear(),
		isRegistered: (accel) => registered.has(accel),
	};
	const HotkeyManager = loadModule("src/main/hotkey-manager.js", {
		electron: { globalShortcut },
	});
	const settings = { get: (key) => hotkeys[key] };
	return { manager: new HotkeyManager(settings), registered };
}

test("opening a popup arms the key, leaving it hands the key back", () => {
	const h = harness({ "hotkeys.confirmPopup": "CommandOrControl+Enter" });
	let confirmed = 0;

	h.manager.registerConfirmPopup(() => confirmed++);
	assert.ok(
		h.registered.has("CommandOrControl+Enter"),
		"the hotkey must be live while the popup is open",
	);

	h.registered.get("CommandOrControl+Enter")();
	assert.equal(confirmed, 1, "pressing it presses OK");

	h.manager.unregisterConfirmPopup();
	assert.equal(
		h.registered.size,
		0,
		"holding Ctrl+Enter globally would swallow it in the editor",
	);
});

test("a rebound key is released with the key it was taken with", () => {
	const hotkeys = { "hotkeys.confirmPopup": "CommandOrControl+Enter" };
	const h = harness(hotkeys);

	h.manager.registerConfirmPopup(() => {});
	hotkeys["hotkeys.confirmPopup"] = "CommandOrControl+K";
	h.manager.unregisterConfirmPopup();

	assert.equal(h.registered.size, 0, "the old accelerator must not linger");
});

test("no accelerator configured means nothing is registered", () => {
	const h = harness({ "hotkeys.confirmPopup": undefined });
	h.manager.registerConfirmPopup(() => {});
	assert.equal(h.registered.size, 0);
	h.manager.unregisterConfirmPopup();
});

function electronLike(settings) {
	state.isActive = true;
	const registered = new Map();
	const id = (accel) => String(accel).toLowerCase();
	const globalShortcut = {
		register: (accel, cb) => {
			if (registered.has(id(accel))) return false;
			registered.set(id(accel), cb);
			return true;
		},
		unregister: (accel) => registered.delete(id(accel)),
		unregisterAll: () => registered.clear(),
		isRegistered: (accel) => registered.has(id(accel)),
	};
	const HotkeyManager = loadModule("src/main/hotkey-manager.js", {
		electron: { globalShortcut },
	});
	const manager = new HotkeyManager({ get: (key) => settings[key] });
	return { manager, press: (accel) => registered.get(id(accel))?.() };
}

test("a snippet that needs pasting takes Ctrl+V, and lets it go with the popup", () => {
	const h = electronLike({ "hotkeys.confirmPopup": "CommandOrControl+Enter" });
	let pasted = 0;
	h.manager.registerConfirmPopup(
		() => {},
		() => pasted++,
	);
	h.press("Control+V");
	assert.equal(pasted, 1);
	h.manager.unregisterConfirmPopup();
	h.press("Control+V");
	assert.equal(pasted, 1, "the editor's own Ctrl+V comes back with the popup");

	const mac = electronLike({ platform: "macos" });
	mac.manager.registerConfirmPopup(
		() => {},
		() => pasted++,
	);
	mac.press("Command+V");
	assert.equal(pasted, 2, "on a Mac it is the editor's Cmd+V");
});

test("Ctrl+V outlives a Ctrl guard that was still held when the popup opened", () => {
	const h = electronLike({
		"hotkeys.confirmPopup": "CommandOrControl+Enter",
		"hotkeys.typing": ["v", "s"],
	});
	let pasted = 0;
	h.manager.guardChord("Control", "s")();
	h.manager.registerConfirmPopup(
		() => {},
		() => pasted++,
	);
	h.press("Control+V");
	assert.equal(
		pasted,
		0,
		"inside LEO's own Ctrl a V is a mashed letter, not the teacher's paste",
	);
	h.manager.disarmChordLayer("Control");
	h.press("Control+V");
	assert.equal(
		pasted,
		1,
		"and the guard going away does not take the key with it",
	);
});

test("while auto-typing is off the key is not taken, because no popup is on screen", () => {
	const h = harness(
		{ "hotkeys.confirmPopup": "CommandOrControl+Enter" },
		{ active: false },
	);
	h.manager.registerConfirmPopup(() => {});
	assert.equal(
		h.registered.size,
		0,
		"a hidden popup must not swallow Ctrl+Enter in the editor",
	);
	state.isActive = true;
});

test("an open ❓ form takes the key from the popup under it, and gives it back", () => {
	const h = harness({ "hotkeys.confirmPopup": "CommandOrControl+Enter" });
	const pressed = [];
	const press = () => h.registered.get("CommandOrControl+Enter")();

	h.manager.registerConfirmPopup(() => pressed.push("popup"));
	h.manager.setConfirmOverride(() => pressed.push("show"));
	press();
	h.manager.setConfirmOverride(null);
	press();
	assert.deepEqual(pressed, ["show", "popup"]);

	h.manager.unregisterConfirmPopup();
	assert.equal(h.registered.size, 0);
});

test("a popup that opens under the ❓ form gets the key once the form is gone", () => {
	const h = harness({ "hotkeys.confirmPopup": "CommandOrControl+Enter" });
	const pressed = [];
	const press = () => h.registered.get("CommandOrControl+Enter")();

	h.manager.setConfirmOverride(() => pressed.push("show"));
	h.manager.registerConfirmPopup(() => pressed.push("popup"));
	press();
	h.manager.setConfirmOverride(null);
	press();
	assert.deepEqual(pressed, ["show", "popup"]);
});

test("the ❓ form's key works with auto-typing off, and goes with the form", () => {
	const h = harness(
		{ "hotkeys.confirmPopup": "CommandOrControl+Enter" },
		{ active: false },
	);
	let shown = 0;

	h.manager.setConfirmOverride(() => shown++);
	h.manager.unregisterConfirmPopup();
	h.registered.get("CommandOrControl+Enter")();
	assert.equal(shown, 1, "turning auto-typing off does not take it away");

	h.manager.setConfirmOverride(null);
	assert.equal(h.registered.size, 0);
});
