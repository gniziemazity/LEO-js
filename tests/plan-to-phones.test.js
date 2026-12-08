"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadModule, fakeIpcRenderer } = require("./helpers/load-module");

function rendererWith(blocks) {
	const ipc = fakeIpcRenderer();
	const LessonRenderer = loadModule("src/renderer/lesson-renderer.js", {
		electron: ipc.stub,
	});
	const lm = { data: blocks, getAllBlocks: () => lm.data };
	const ui = { remotesConnected: true };
	const renderer = new LessonRenderer(lm, ui, {});
	const plans = () =>
		ipc.sent.filter((m) => m.ch === "update-plan-data").map((m) => m.payload);
	return { renderer, lm, ui, plans };
}

const plain = (text) => ({ type: "other", text });
const step = (globalIndex, char) => ({
	type: "char",
	blockIndex: 1,
	globalIndex,
	char,
	element: {},
});

test("phones are sent the plan only when what they would receive changed", () => {
	const r = rendererWith([plain("a")]);
	const steps = [step(0, "x"), step(1, "y")];
	r.renderer.broadcastLessonData(steps);
	r.renderer.broadcastLessonData(steps.map((s) => ({ ...s, element: {} })));
	r.renderer.broadcastLessonData();
	assert.equal(r.plans().length, 1, "an identical plan was sent again");
	assert.deepEqual(
		r.plans()[0].executionSteps.map((s) => s.char),
		["x", "y"],
	);
	r.renderer.broadcastLessonData([step(0, "x"), step(1, "z")]);
	assert.equal(r.plans().length, 2, "a changed step must be sent");
	r.renderer.broadcastLessonData([step(0, "x")]);
	assert.equal(r.plans().length, 3, "a removed step must be sent");
	r.lm.data[0].text = "b";
	r.renderer.broadcastLessonData();
	assert.equal(r.plans().length, 4, "a changed block must be sent");
});

test("a plan that changed while no phone was connected is sent when one connects", () => {
	const r = rendererWith([plain("a")]);
	r.renderer.broadcastLessonData([step(0, "x")]);
	r.ui.remotesConnected = false;
	r.lm.data[0].text = "b";
	r.renderer.broadcastLessonData([step(0, "y")]);
	assert.equal(
		r.plans().length,
		1,
		"nothing goes out with no phone connected",
	);
	r.ui.remotesConnected = true;
	r.renderer.broadcastLessonData();
	assert.equal(r.plans().length, 2);
	assert.equal(r.plans()[1].blocks[0].text, "b");
	assert.equal(r.plans()[1].executionSteps[0].char, "y");
});
