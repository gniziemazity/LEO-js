"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { buildRemote } = require("./helpers/remote-dom");
const SettingsManager = require("../src/main/settings-manager");

function remoteWith(settings) {
	const h = buildRemote();
	h.api.initTouchpad();
	h.api.applySettings(settings);
	h.api.setAutoTypingActive(true);
	h.api.setTouchpadMode("mouse");
	h.sent.length = 0;
	return h;
}

function touch(id, x, y) {
	return { identifier: id, clientX: x, clientY: y };
}

function drag(h, fromX, fromY, toX, toY) {
	const pad = h.nodes.touchpadOverlay;
	h.fire(pad, "touchstart", {
		touches: [touch(1, fromX, fromY)],
		changedTouches: [touch(1, fromX, fromY)],
	});
	h.fire(pad, "touchmove", {
		touches: [touch(1, toX, toY)],
		changedTouches: [touch(1, toX, toY)],
	});
	return h.sent
		.filter((m) => m.type === "mouse-move")
		.map(({ data }) => ({ dx: data.dx + 0, dy: data.dy + 0 }));
}

function scroll(h, dx, dy) {
	const pad = h.nodes.touchpadOverlay;
	const a = touch(1, 100, 100);
	const b = touch(2, 160, 100);
	h.fire(pad, "touchstart", { touches: [a, b], changedTouches: [b] });
	h.fire(pad, "touchmove", {
		touches: [touch(1, 100 + dx, 100 + dy), touch(2, 160 + dx, 100 + dy)],
		changedTouches: [],
	});
	return h.sent
		.filter((m) => m.type === "mouse-scroll")
		.reduce((sum, m) => sum + m.data.dy, 0);
}

const rotationClasses = (h) =>
	[...h.body.classList._set].filter((c) => c.startsWith("rotation-"));

test("the phone carries exactly one rotation, and a missing one is clockwise", () => {
	const h = buildRemote();
	h.api.applySettings({ popupRotation: "none" });
	assert.deepEqual(rotationClasses(h), ["rotation-none"]);
	h.api.applySettings({ popupRotation: "counterclockwise" });
	assert.deepEqual(rotationClasses(h), ["rotation-counterclockwise"]);
	h.api.applySettings({});
	assert.deepEqual(rotationClasses(h), ["rotation-clockwise"]);
	h.api.applySettings({ popupRotation: "sideways" });
	assert.deepEqual(rotationClasses(h), ["rotation-clockwise"]);
});

test("up on the glass is up on the screen, however the phone is held", () => {
	assert.deepEqual(
		drag(remoteWith({ popupRotation: "none" }), 100, 200, 100, 180),
		[{ dx: 0, dy: -60 }],
		"portrait: the page's up is the phone's top",
	);
	assert.deepEqual(
		drag(remoteWith({ popupRotation: "clockwise" }), 100, 200, 120, 200),
		[{ dx: 0, dy: -60 }],
		"turned for a clockwise popup, the phone's top is the page's right",
	);
	assert.deepEqual(
		drag(
			remoteWith({ popupRotation: "counterclockwise" }),
			100,
			200,
			80,
			200,
		),
		[{ dx: 0, dy: -60 }],
		"and for a counterclockwise one, the page's left",
	);
});

test("two-finger scroll follows the same rotation as the pointer", () => {
	const up = (popupRotation, dx, dy) =>
		scroll(remoteWith({ popupRotation }), dx, dy);
	const portrait = up("none", 0, -20);
	assert.ok(portrait !== 0, "setup: a scroll was sent");
	assert.equal(up("clockwise", 20, 0), portrait);
	assert.equal(up("counterclockwise", -20, 0), portrait);
	assert.equal(
		up("none", 20, 0),
		0,
		"sideways travel scrolls nothing upright",
	);
});

test("a mode that needs the phone sideways takes the rotation, and clockwise when there is none", () => {
	const h = buildRemote();
	const cases = [
		["clockwise", "clockwise"],
		["counterclockwise", "counterclockwise"],
		["none", "clockwise"],
	];
	for (const [popupRotation, held] of cases) {
		h.api.applySettings({ popupRotation });
		assert.equal(h.api.sidewaysRotation(), held, popupRotation);
	}
});

test("a saved left hand keeps its popups turned the way they always were", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "leo-rotation-"));
	const loaded = (saved) => {
		const manager = new SettingsManager();
		manager.settingsPath = path.join(dir, "settings.json");
		fs.writeFileSync(manager.settingsPath, JSON.stringify(saved));
		const settings = manager.load();
		assert.ok(
			!("touchpadSide" in settings),
			"the old side setting is retired once read",
		);
		return settings.popupRotation;
	};
	try {
		assert.equal(loaded({ touchpadSide: "left" }), "counterclockwise");
		assert.equal(loaded({ touchpadSide: "right" }), "clockwise");
		assert.equal(loaded({}), "clockwise");
		assert.equal(
			loaded({ touchpadSide: "left", popupRotation: "none" }),
			"none",
			"a rotation the teacher chose is never second-guessed",
		);
		assert.equal(
			loaded({ touchpadSide: "left", popupRotation: "clockwise" }),
			"clockwise",
		);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});
