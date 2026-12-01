"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

const { buildRemote } = require("./helpers/remote-dom.js");

const ROSTER = ["Ana", "Bo", "Cy", "Di"];
const PHOTO = { width: 4000, height: 3000 };
const SPOT = { x: 10, y: 10 };
const POSITION = {
	topLeft: SPOT,
	topRight: SPOT,
	bottomRight: SPOT,
	bottomLeft: SPOT,
};

function phone(present = null) {
	const readers = [];
	class CardReader {
		constructor() {
			this.jobs = [];
			readers.push(this);
		}
		postMessage(job) {
			this.jobs.push(job);
		}
		terminate() {
			this.terminated = true;
		}
		answer(...texts) {
			const { id } = this.jobs.shift();
			this.onmessage({
				data: {
					id,
					reads: texts.map((text) => ({ text, position: POSITION })),
				},
			});
		}
		fail() {
			this.onerror({ preventDefault() {} });
		}
	}
	const ctx = buildRemote({ Worker: CardReader });
	ctx.api.setStudents(ROSTER);
	ctx.api.setPresent(present);
	return { ...ctx, readers };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));
const shots = (ctx, id) => ctx.nodes[id].children.map((c) => c.className);

const marks = (shot) =>
	shot.children[1].children.map((polygon) => polygon.getAttribute("class"));

const presentSent = (ctx) =>
	ctx.sent.filter((m) => m.type === "set-present").map((m) => m.data);

test("photos taken back to back are all read, one at a time, each saved as it lands", async () => {
	const ctx = phone();
	ctx.api.openScanner();
	ctx.api.scanPhotoChosen([PHOTO]);
	ctx.api.scanPhotoChosen([PHOTO]);
	await settle();
	const [reader] = ctx.readers;
	assert.equal(ctx.nodes.scStatus.textContent, "Reading 2 photos…");
	assert.deepEqual(
		shots(ctx, "scShots"),
		["scan-shot reading", "scan-shot reading"],
		"both photos are on screen before either is read",
	);
	assert.equal(reader.jobs.length, 1, "one photo's pixels at a time");
	assert.ok(reader.jobs[0].width <= 4096 && reader.jobs[0].height <= 4096);

	reader.answer("1", "3");
	await settle();
	assert.equal(ctx.nodes.scStatus.textContent, "Reading 1 photo…");
	assert.deepEqual(presentSent(ctx), [{ ids: [1, 3] }]);
	assert.equal(reader.jobs.length, 1, "the second photo goes next");

	reader.answer("3", "4", "https://example.org");
	await settle();
	assert.equal(ctx.nodes.scStatus.textContent, "");
	assert.deepEqual(shots(ctx, "scShots"), ["scan-shot", "scan-shot"]);
	assert.deepEqual(
		marks(ctx.nodes.scShots.children[0]),
		[
			"scan-mark scan-mark-card",
			"scan-mark scan-mark-card",
			"scan-mark scan-mark-other",
		],
		"a card of the class is outlined in yellow, anything else in grey",
	);
	assert.deepEqual(presentSent(ctx), [{ ids: [1, 3] }, { ids: [1, 3, 4] }]);
});

test("a photo counts as the toggle says when it is read, so the toggle can come first or after", async () => {
	const ctx = phone();
	ctx.api.openScanner();
	ctx.api.scanPhotoChosen([PHOTO]);
	ctx.api.scanToggleMode();
	await settle();
	ctx.readers[0].answer("2");
	await settle();
	assert.deepEqual(presentSent(ctx), [{ ids: [1, 3, 4] }]);
	ctx.api.scanToggleMode();
	assert.deepEqual(presentSent(ctx).at(-1), { ids: [2] });
});

test("a photo source takes over the camera, and a source that declines leaves it to the input", async () => {
	const ctx = phone();
	const clicks = [];
	ctx.nodes.scInput.click = () => clicks.push("scInput");
	ctx.nodes.plInput.click = () => clicks.push("plInput");
	const calls = [];
	let accept = true;
	ctx.api.registerPhotoSource({
		open(overlay) {
			calls.push(["open", overlay.photoLabel()]);
			return accept;
		},
		close(overlay) {
			calls.push(["close", overlay.photoLabel()]);
		},
	});

	ctx.api.openPoll("Is it clear?", [
		{ label: "a)", text: "yes" },
		{ label: "b)", text: "no" },
	]);
	ctx.api.pollAddPhoto();
	ctx.api.pollNext();
	ctx.api.pollAddPhoto();
	assert.deepEqual(calls, [
		["open", "a)"],
		["open", "b)"],
	]);
	assert.deepEqual(clicks, [], "the camera app is never opened");

	ctx.api.closeActiveOverlay();
	assert.deepEqual(calls.at(-1), ["close", "b)"], "closing stops the camera");

	accept = false;
	ctx.api.openScanner();
	ctx.api.scanAddPhoto();
	assert.deepEqual(clicks, ["scInput"]);
});

test("closing the popup drops the photos it was still reading", async () => {
	const ctx = phone();
	ctx.api.openScanner();
	ctx.api.scanPhotoChosen([PHOTO]);
	ctx.api.scanPhotoChosen([PHOTO]);
	await settle();
	ctx.api.closeActiveOverlay();
	const [reader] = ctx.readers;
	reader.answer("1");
	await settle();
	assert.equal(reader.jobs.length, 0, "the second photo is never read");
	ctx.api.openScanner();
	assert.equal(
		ctx.nodes.scGrid.children.filter((b) =>
			b.classList.contains("scan-present"),
		).length,
		0,
	);
	assert.equal(ctx.nodes.scStatus.textContent, "");
	assert.equal(ctx.nodes.scShots.children.length, 0);
	assert.deepEqual(presentSent(ctx), []);
});

test("a round of the poll cannot be left while its photos are being read", async () => {
	const ctx = phone([1, 2, 3]);
	ctx.api.openPoll("Is it clear?", [
		{ label: "a)", text: "yes" },
		{ label: "b)", text: "no" },
	]);
	ctx.api.pollPhotoChosen([PHOTO]);
	await settle();
	assert.equal(ctx.nodes.plNext.disabled, true);
	ctx.api.pollNext();
	assert.equal(ctx.sent.filter((m) => m.type === "poll-result").length, 0);

	ctx.readers[0].answer("2");
	await settle();
	assert.equal(ctx.nodes.plNext.disabled, false);
	ctx.api.pollNext();
	ctx.api.pollNext();
	assert.deepEqual(
		ctx.sent.find((m) => m.type === "poll-result").data.answers,
		[[2, 0]],
	);
});

test("a reader that fails to load says so, and the next photo loads it again", async () => {
	const ctx = phone();
	ctx.api.openScanner();
	ctx.api.scanPhotoChosen([PHOTO]);
	await settle();
	ctx.readers[0].fail();
	await settle();
	assert.equal(ctx.readers[0].terminated, true);
	assert.equal(
		ctx.nodes.scStatus.textContent,
		"The QR reader could not be loaded.",
	);

	ctx.api.scanPhotoChosen([PHOTO]);
	await settle();
	assert.equal(ctx.readers.length, 2);
	ctx.readers[1].answer("2");
	await settle();
	assert.equal(ctx.nodes.scStatus.textContent, "", "the failure is cleared");
});
