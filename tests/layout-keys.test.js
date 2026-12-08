"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { loadModule } = require("./helpers/load-module");

const MAIN = path.resolve(__dirname, "..", "src/main");
const state = require(path.join(MAIN, "state.js"));
const layoutKeys = require(path.join(MAIN, "layout-keys.js"));

test("VkKeyScan's answers on a Finnish layout become the accelerators for those keys", () => {
	const found = layoutKeys.parseLookup(
		"229 221\r\n246 192\r\n228 222\r\n252 -1\r\n233 1593\r\n",
	);
	assert.equal(found.get("å"), "]", "VK_OEM_6");
	assert.equal(found.get("ö"), "`", "VK_OEM_3");
	assert.equal(found.get("ä"), "'", "VK_OEM_7");
	assert.equal(found.get("ü"), null, "not on this layout");
	assert.equal(found.get("é"), null, "needs AltGr, so it is not a plain key");
});

function manager(answers) {
	const registered = new Map();
	const log = [];
	const globalShortcut = {
		register: (accel, cb) => {
			if (/[^\x00-\x7f]/.test(accel)) {
				throw new Error(`conversion failure from ${accel}`);
			}
			log.push(`+${accel}`);
			registered.set(accel, cb);
			return true;
		},
		unregister: (accel) => {
			log.push(`-${accel}`);
			registered.delete(accel);
		},
		unregisterAll: () => registered.clear(),
		isRegistered: (accel) => registered.has(accel),
	};
	const HotkeyManager = loadModule("src/main/hotkey-manager.js", {
		electron: { globalShortcut },
		"./layout-keys": {
			...layoutKeys,
			lookupLayoutKeys: async () => answers.shift() || new Map(),
		},
	});
	const settings = { "hotkeys.typing": ["a", "å", "ö", "ä"] };
	const hm = new HotkeyManager({ get: (key) => settings[key] });
	return { hm, registered, log };
}

test("åöä are registered as the keys that type them, not handed to Electron as is", async () => {
	state.isActive = true;
	const { hm, registered } = manager([
		new Map([
			["å", "]"],
			["ö", "`"],
			["ä", "'"],
		]),
	]);

	hm.registerAutoTypingHotkeys();
	assert.deepEqual([...registered.keys()], ["a"], "unknown until looked up");

	await hm.refreshLayoutKeys();
	assert.deepEqual([...registered.keys()].sort(), ["'", "]", "`", "a"]);
});

test("typing å releases its key for the keystroke and takes it back", async () => {
	state.isActive = true;
	const { hm, registered } = manager([new Map([["å", "]"]])]);
	await hm.refreshLayoutKeys();

	const released = hm.releaseAutoTypingHotkeysFor("Å");
	assert.deepEqual(released, ["å"]);
	assert.equal(registered.has("]"), false);
	hm.restoreAutoTypingHotkeys(released);
	assert.equal(registered.has("]"), true);
});

test("a key not on the layout is skipped, never thrown", async () => {
	state.isActive = true;
	const { hm, registered } = manager([new Map([["å", null]])]);
	await hm.refreshLayoutKeys();
	assert.equal(registered.size, 1);
	assert.deepEqual(hm.releaseAutoTypingHotkeysFor("å"), ["å"]);
	hm.restoreAutoTypingHotkeys(["å"]);
});

test("a changed layout moves the key, registering the new one before releasing the old", async () => {
	state.isActive = true;
	const { hm, registered, log } = manager([
		new Map([["å", "]"]]),
		new Map([["å", "["]]),
	]);
	await hm.refreshLayoutKeys();
	log.length = 0;
	await hm.refreshLayoutKeys();
	assert.deepEqual(log, ["+[", "-]"]);
	assert.equal(registered.has("]"), false);
});
