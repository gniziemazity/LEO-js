"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
	buildArtificialLogEvents,
} = require("../src/renderer/log-event-builder.js");
const {
	expandEvents,
	replayStep,
} = require("../lesson_tools/shared/simulator-model.js");
const {
	pauseStepIn,
	previewFileKey,
} = require("../lesson_tools/simulator/simulator.js");

const STEPS = [
	{ type: "block", text: "Explain why we start from the call" },
	{ type: "char", char: "a" },
	{ type: "block", blockType: "code" },
	{ type: "block", text: "❓ Where does the largest value end up?" },
	{ type: "block", text: "📋 x = 1;" },
	{ type: "block", text: "🖼️ diagram.png" },
	{ type: "block", text: "   " },
	{ type: "block", blockType: "go-to", target: "DEV", note: "Checkpoint" },
	{ type: "block", blockType: "go-to", target: "script.js", note: "" },
	{ type: "block", blockType: "go-to", target: "a.js", fromStart: true },
	{ type: "block", text: "A note from a start file", fromStart: true },
];

const withoutTs = (events) => events.map(({ timestamp, ...rest }) => rest);

test("the artificial log carries notes, questions, images and go-tos, each go-to note before its move", () => {
	assert.deepEqual(withoutTs(buildArtificialLogEvents(STEPS)), [
		{ note: "Explain why we start from the call", note_kind: "note" },
		{ char: "a" },
		{ note: "Where does the largest value end up?", note_kind: "question" },
		{ code_insert: "x = 1;" },
		{ note: "diagram.png", note_kind: "image" },
		{ note: "Go to Dev Tools: Checkpoint", note_kind: "go-to" },
		{ move_to: "DEV" },
		{ note: "Go to script.js", note_kind: "go-to" },
		{ move_to: "script.js" },
		{ move_to: "a.js" },
	]);
});

test("a go-to note shares its go-to's timestamp, so the pause comes right before the move", () => {
	const events = buildArtificialLogEvents(STEPS);
	const i = events.findIndex((e) => e.note_kind === "go-to");
	assert.equal(events[i].timestamp, events[i + 1].timestamp);
	assert.equal(events[i + 1].move_to, "DEV");
});

test("expandEvents turns note events into note micro-steps with their kind", () => {
	const micro = expandEvents(buildArtificialLogEvents(STEPS));
	assert.deepEqual(
		micro.filter((m) => m[0] === "note").map((m) => [m[1], m[4]]),
		[
			["Explain why we start from the call", "note"],
			["Where does the largest value end up?", "question"],
			["diagram.png", "image"],
			["Go to Dev Tools: Checkpoint", "go-to"],
			["Go to script.js", "go-to"],
		],
	);
	const kinds = micro.map((m) => m[0]);
	const goToNote = micro.findIndex((m) => m[4] === "go-to");
	assert.equal(kinds[goToNote + 1], "switch_editor");
});

test("expandEvents defaults a note without a kind to a plain note", () => {
	const [step] = expandEvents([{ note: "hello", timestamp: 1 }]);
	assert.deepEqual(step, ["note", "hello", 1, step[3], "note"]);
});

test("a pinned image or web note carries the pin into its micro-step", () => {
	const [web, image] = expandEvents([
		{
			note: "https://visualgo.net",
			note_kind: "web",
			pin: true,
			timestamp: 1,
		},
		{ note: "flex.webp", note_kind: "image", timestamp: 2 },
	]);
	assert.deepEqual(web, [
		"note",
		"https://visualgo.net",
		1,
		web[3],
		"web",
		true,
	]);
	assert.deepEqual(image, ["note", "flex.webp", 2, image[3], "image"]);
});

test("the artificial log carries a web page and the pin of a pinned window", () => {
	const events = withoutTs(
		buildArtificialLogEvents([
			{ type: "block", text: "🌐 https://visualgo.net", pin: true },
			{ type: "block", text: "🖼️ flex.webp" },
		]),
	);
	assert.deepEqual(events, [
		{ note: "https://visualgo.net", note_kind: "web", pin: true },
		{ note: "flex.webp", note_kind: "image" },
	]);
});

test("replayStep logs a note with its icon and changes nothing else", () => {
	const logged = [];
	const delay = replayStep({}, ["note", "Predict it", 5, 15, "question"], {
		log: (ts, msg) => logged.push([ts, msg]),
	});
	assert.equal(delay, 15);
	assert.deepEqual(logged, [[5, "❓  Predict it"]]);
});

test("pauseStepIn finds the first note inside the span, or -1", () => {
	const micro = [
		["char", "a"],
		["note", "one"],
		["char", "b"],
		["note", "two"],
	];
	assert.equal(pauseStepIn(micro, 0, 4), 1);
	assert.equal(pauseStepIn(micro, 2, 4), 3);
	assert.equal(pauseStepIn(micro, 2, 3), -1);
	assert.equal(pauseStepIn(micro, 0, 1), -1);
	assert.equal(pauseStepIn([], 0, 0), -1);
});

test("previewFileKey previews the main editor, else the plan's index.html, else its first HTML file", () => {
	const t = (text) => ({ text });
	assert.equal(
		previewFileKey({ MAIN: t("<p>main</p>"), "index.html": t("<p>i</p>") }),
		"MAIN",
	);
	assert.equal(
		previewFileKey({
			MAIN: t(""),
			"about.html": t("<p>a</p>"),
			"index.html": t("<p>i</p>"),
			"script.js": t("x"),
		}),
		"index.html",
	);
	assert.equal(
		previewFileKey({
			MAIN: t(""),
			"page.htm": t("<p>p</p>"),
			"a.css": t(""),
		}),
		"page.htm",
	);
	assert.equal(
		previewFileKey({ MAIN: t(""), "index.html": t(""), "a.js": t("x") }),
		"MAIN",
	);
});
