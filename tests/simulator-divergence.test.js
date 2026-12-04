"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
	divergenceFileKey,
	divergenceFinalPos,
	divergenceIndexForFile,
	divergenceSeekShades,
	divergenceShades,
	divergenceSpots,
	divergenceStudentAt,
	divergenceStudentDirs,
	divergenceTipRows,
} = require("../lesson_tools/shared/divergence-data.js");
const {
	goToDestination,
	goToNoteParts,
	goToTargetsDev,
	mediaSrc,
	noteAt,
	noteDisplayText,
	noteSteps,
	questionEnds,
	questionInteractions,
	answeredByText,
	simLogUrlAllowed,
	tsDayTitle,
	withLogNotes,
} = require("../lesson_tools/simulator/simulator.js");

test("a log URL loads only from the tools' own site or LEO-js's main branch", () => {
	const at = "https://dataset.example";
	const ok = (u) =>
		simLogUrlAllowed(new URL(u, `${at}/tools/simulator.html`), at);
	assert.equal(ok("../demo/a.log"), true);
	assert.equal(
		ok(
			"https://raw.githubusercontent.com/gniziemazity/LEO-js/main/plans/rulebook-demo/bubble-sort.log",
		),
		true,
	);
	assert.equal(
		ok("https://raw.githubusercontent.com/someone/LEO-js/main/a.log"),
		false,
	);
	assert.equal(
		ok("https://raw.githubusercontent.com/gniziemazity/LEO-js/0123abc/a.log"),
		false,
		"a commit from a fork is reachable through the parent's raw URL",
	);
	assert.equal(
		ok(
			"https://raw.githubusercontent.com/gniziemazity/LEO-js/main.evil/a.log",
		),
		false,
	);
	assert.equal(ok("https://evil.example/a.log"), false);
});

const missing = (start, end) => ({ token: "x", label: "missing", start, end });

test("a note stays on screen until the next note replaces it", () => {
	const micro = [
		["char"],
		["note", "a", 0, 0, "note"],
		["char"],
		["char"],
		["note", "b", 0, 0, "note"],
		["char"],
	];
	const notes = noteSteps(micro);
	assert.deepEqual(notes, [1, 4]);
	assert.equal(noteAt(micro, notes, 0), -1);
	assert.equal(noteAt(micro, notes, 1), -1);
	assert.equal(noteAt(micro, notes, 2), 1);
	assert.equal(noteAt(micro, notes, 4), 1);
	assert.equal(noteAt(micro, notes, 5), 4);
	assert.equal(noteAt(micro, notes, 6), 4);
	assert.equal(noteAt([], [], 3), -1);
});

for (const kind of ["web", "image"]) {
	test(`a ${kind} note stays in the banner like a note, and opens no window by itself`, () => {
		const micro = [
			["note", "x", 0, 0, kind, true],
			["char"],
			["char"],
			["note", "b", 0, 0, "note"],
		];
		const notes = noteSteps(micro);
		assert.equal(noteAt(micro, notes, 1), 0);
		assert.equal(noteAt(micro, notes, 3), 0);
		assert.equal(noteAt(micro, notes, 4), 3);
	});
}

for (const kind of ["question", "go-to"]) {
	test(`a ${kind} goes away at the first step after it, the moment the lesson moves on`, () => {
		const micro = [
			["note", "intro", 0, 0, "note"],
			["char"],
			["note", "why?", 0, 0, kind],
			["char"],
			["char"],
		];
		const notes = noteSteps(micro);
		assert.equal(noteAt(micro, notes, 2), 0);
		assert.equal(noteAt(micro, notes, 3), 2);
		assert.equal(noteAt(micro, notes, 4), -1);
		assert.equal(noteAt(micro, notes, 5), -1);
	});
}

test("a student's code is shown only where they wrote something else", () => {
	assert.deepEqual(
		divergenceStudentAt({
			...missing(5, 8),
			paired_with: { file: "s.js", start: 40, end: 46, token: "BigInt" },
			insert_at: { file: "s.js", pos: 12 },
		}),
		{ file: "s.js", start: 40, end: 46 },
	);
	assert.equal(
		divergenceStudentAt({
			...missing(5, 8),
			insert_at: { file: "s.html", pos: 0 },
		}),
		null,
		"a token the student never typed has no code of theirs to show",
	);
	assert.equal(divergenceStudentAt(missing(5, 8)), null);
});

test("an image comes from the data source by name, else from the plan's images folder", () => {
	assert.equal(
		mediaSrc(
			"image",
			"a.png",
			{ "a.png": "data:x" },
			"http://h/plans/images/",
		),
		"data:x",
	);
	assert.equal(
		mediaSrc("image", "my pic.png", {}, "http://h/plans/images/"),
		"http://h/plans/images/my%20pic.png",
	);
	assert.equal(mediaSrc("image", "a.png", {}, ""), "");
	assert.equal(mediaSrc("web", "https://a.dev/x", {}, ""), "https://a.dev/x");
	assert.equal(
		mediaSrc("web", "javascript:alert(1)", {}, ""),
		"",
		"only http(s) pages",
	);
});

test("an answered question stays until it was closed, and a note stays through it", () => {
	const micro = [
		["note", "intro", 100, 0, "note"],
		["char", "a", 150],
		["note", "Why?", 1000, 0, "question"],
		["char", "b", 2000],
		["char", "c", 5000],
		["char", "d", 6000],
	];
	const notes = noteSteps(micro);
	const ends = questionEnds(micro, notes, [
		{
			timestamp: 1001,
			interaction: "teacher-question",
			info: "Why?",
			closed_at: 5500,
		},
		{
			timestamp: 1000,
			interaction: "student-question",
			info: "How?",
			closed_at: 9000,
		},
	]);
	assert.deepEqual([...ends], [[2, 5500]]);
	assert.equal(noteAt(micro, notes, 2, ends), 0);
	assert.equal(noteAt(micro, notes, 3, ends), 2);
	assert.equal(noteAt(micro, notes, 4, ends), 2);
	assert.equal(noteAt(micro, notes, 5, ends), 2);
	assert.equal(noteAt(micro, notes, 6, ends), -1);
	assert.deepEqual(
		[
			...questionEnds(micro, notes, [
				{
					timestamp: 4000,
					interaction: "teacher-question",
					closed_at: 5500,
				},
			]),
		],
		[],
		"an interaction seconds away belongs to another question",
	);
});

test("a go-to's description is split off its destination, for the note-coloured chip", () => {
	assert.deepEqual(goToNoteParts("Go to ⚓3⚓: Add styles: twice"), {
		where: "Go to ⚓3⚓",
		why: "Add styles: twice",
	});
	assert.deepEqual(
		goToNoteParts("Go to Main Editor → ⚓1⚓"),
		{ where: "Go to Main Editor → ⚓1⚓", why: "" },
		"a go-to derived from an older log has no description",
	);
});

test("a question's banner names who answered, the teacher as Teacher", () => {
	const names = { 7: "Ada", 9: "Linus" };
	const lookup = (id) => names[String(id).trim()] || String(id).trim();
	assert.equal(answeredByText([7, 9], lookup), "Ada, Linus");
	assert.equal(answeredByText("9, 7", lookup), "Linus, Ada");
	assert.equal(answeredByText([0], lookup), "Teacher");
	assert.equal(
		answeredByText([-1], lookup),
		"Someone",
		"no roster: an unnamed student",
	);
	assert.equal(answeredByText(null, lookup), "");
	assert.equal(answeredByText([], lookup), "");
});

test("a question note finds its interaction, answered or still open", () => {
	const micro = [
		["note", "Why?", 1000, 0, "question"],
		["char", "a", 1500],
		["note", "How?", 8000, 0, "question"],
	];
	const notes = noteSteps(micro);
	const asked = questionInteractions(micro, notes, [
		{
			timestamp: 1001,
			interaction: "teacher-question",
			answered_by: [7],
			closed_at: 5000,
		},
		{ timestamp: 8000, interaction: "teacher-question", answered_by: [] },
		{ timestamp: 8001, interaction: "student-question", answered_by: [9] },
	]);
	assert.deepEqual([...asked.keys()], [0, 2]);
	assert.deepEqual(asked.get(0).answered_by, [7]);
	assert.deepEqual(
		[
			...questionEnds(micro, notes, [
				{ timestamp: 8000, interaction: "teacher-question" },
			]),
		],
		[],
		"only a closed one gives the banner an end",
	);
});

test("the timestamp's tooltip names the day", () => {
	const title = tsDayTitle(new Date(2026, 10, 28, 12, 21, 7).getTime());
	for (const part of ["Saturday", "28", "November", "2026", "12:21:07"])
		assert.ok(title.includes(part), `${title} lacks ${part}`);
});

test("the banner shows an anchor as a bare ⚓, without its number", () => {
	assert.equal(
		noteDisplayText("Go to ⚓12⚓: back to the loop"),
		"Go to ⚓: back to the loop",
	);
	assert.equal(
		noteDisplayText("Go to Main Editor → ⚓1⚓"),
		"Go to Main Editor → ⚓",
	);
	assert.equal(noteDisplayText("Go to app.js"), "Go to app.js");
});

test("a go-to lands on the last anchor of the moves right after it, in the file they switch to", () => {
	const micro = [
		["note", "Go to app.js", 0, 0, "go-to"],
		["switch_file", "app.js"],
		["move_anchor", "⚓3⚓"],
		["char", "a"],
		["move_anchor", "⚓9⚓"],
	];
	assert.deepEqual(goToDestination(micro, 0), {
		file: "app.js",
		anchor: "⚓3⚓",
	});
	const main = [["note"], ["switch_editor", "main"], ["move_anchor", "⚓1⚓"]];
	assert.deepEqual(goToDestination(main, 0), {
		file: "MAIN",
		anchor: "⚓1⚓",
	});
	const here = [["note"], ["switch_editor", "dev"], ["move_anchor", "⚓1⚓"]];
	assert.deepEqual(goToDestination(here, 0), { file: null, anchor: "⚓1⚓" });
	assert.equal(
		goToDestination([["note"], ["switch_file", "a.css"], ["char", "x"]], 0),
		null,
	);
	assert.equal(goToDestination([["note"]], 0), null);
});

test("the reconstructed file is the main editor, any other file keeps its name", () => {
	assert.equal(divergenceFileKey("reconstructed.html"), "MAIN");
	assert.equal(divergenceFileKey("reconstructed.py"), "MAIN");
	assert.equal(divergenceFileKey("app.js"), "app.js");
});

test("student folders are the anon_ids subfolders, each once", () => {
	assert.deepEqual(
		divergenceStudentDirs([
			"anon_ids/3/index.html",
			"anon_ids/3/diff_marks_ideal.json",
			"anon_ids/12/index.html",
			"reconstructed/reconstructed.html",
			"anon_ids/log.json",
		]),
		["anon_ids/3/", "anon_ids/12/"],
	);
});

test("counts students once per offset and ignores everything but missing marks", () => {
	const a = {
		teacher_files: {
			"reconstructed.html": [
				missing(2, 5),
				missing(3, 4),
				{ token: "c", label: "comment", start: 0, end: 2 },
			],
		},
	};
	const b = { teacher_files: { "reconstructed.html": [missing(4, 6)] } };
	const { perFile, max } = divergenceSpots([a, b]);
	const c = perFile.get("MAIN");
	assert.deepEqual(
		[0, 1, 2, 3, 4, 5, 6].map((p) => c.get(p)?.students),
		[undefined, undefined, [0], [0], [0, 1], [1], undefined],
	);
	assert.equal(max, 2);
});

const spotsOf = (counts) =>
	new Map(
		[...counts].map(([pos, n]) => [
			pos,
			{ token: "x", students: [...Array(n).keys()] },
		]),
	);

test("a live character takes the count of the final offset it was typed to", () => {
	const tsToPos = new Map([
		[100, [{ file: "MAIN", pos: 0 }]],
		[
			200,
			[
				{ file: "MAIN", pos: 1 },
				{ file: "other.js", pos: 0 },
			],
		],
		[300, [{ file: "MAIN", pos: 2 }]],
	]);
	const index = divergenceIndexForFile(tsToPos, "MAIN");
	const spots = spotsOf([
		[1, 2],
		[2, 1],
	]);
	assert.deepEqual(
		divergenceShades([100, 999, 200, 300], index, spots, 2),
		[0, 0, 100, 50],
	);
});

test("characters sharing a timestamp map to the final offsets in order", () => {
	const tsToPos = new Map([
		[
			7,
			[
				{ file: "MAIN", pos: 0 },
				{ file: "MAIN", pos: 1 },
			],
		],
	]);
	const index = divergenceIndexForFile(tsToPos, "MAIN");
	const spots = spotsOf([[1, 1]]);
	assert.deepEqual(divergenceShades([7, 7], index, spots, 1), [0, 100]);
	assert.deepEqual(divergenceShades([7, 7, 7], index, spots, 1), [0, 100, 0]);
});

test("a single student among many still gets a visible shade", () => {
	const index = new Map([[1, [0]]]);
	assert.deepEqual(divergenceShades([1], index, spotsOf([[0, 1]]), 40), [10]);
});

test("a hovered character finds the same final offset its shade came from", () => {
	const index = new Map([
		[5, [3]],
		[7, [0, 1]],
	]);
	assert.equal(divergenceFinalPos([7, 5, 7], index, 0), 0);
	assert.equal(divergenceFinalPos([7, 5, 7], index, 1), 3);
	assert.equal(divergenceFinalPos([7, 5, 7], index, 2), 1);
	assert.equal(divergenceFinalPos([7, 7, 7], index, 2), null);
	assert.equal(divergenceFinalPos([9], index, 0), null);
});

test("every offset of a missing token knows its token and every student who missed it, timestamp or not", () => {
	const marks = [
		{
			teacher_files: {
				"reconstructed.html": [
					{ ...missing(2, 4), token: "id", timestamp: "10:00:01.250" },
				],
			},
		},
		{
			teacher_files: {
				"reconstructed.html": [{ ...missing(3, 5), token: "d;" }],
			},
		},
	];
	const { perFile, missing: perStudent } = divergenceSpots(marks);
	const at = perFile.get("MAIN");
	const [a] = marks[0].teacher_files["reconstructed.html"];
	const [b] = marks[1].teacher_files["reconstructed.html"];
	assert.deepEqual(at.get(2), { token: "id", students: [0], marks: [a] });
	assert.deepEqual(at.get(3), {
		token: "id",
		students: [0, 1],
		marks: [a, b],
	});
	assert.deepEqual(at.get(4), { token: "d;", students: [1], marks: [b] });
	assert.equal(at.get(5), undefined);
	assert.deepEqual(perStudent, [1, 1]);
});

test("only the students who missed it get a row: what they typed instead, or nothing", () => {
	const swapped = {
		...missing(0, 5),
		paired_with: {
			file: "index.html",
			start: 9,
			end: 14,
			token: "452px",
			label: "extra",
		},
	};
	const spot = {
		token: "425px",
		students: [0, 1, 2],
		marks: [missing(0, 5), swapped, missing(0, 5)],
	};
	const students = [
		{ id: "10", name: "Ann", missing: 7 },
		{ id: "3", name: "Bob", missing: 2 },
		{ id: "2", name: "", missing: 7 },
		{ id: "8", name: "Cy", missing: 4 },
	];
	assert.deepEqual(
		divergenceTipRows(spot, students).map((r) => [r.id, r.typed]),
		[
			["3", "452px"],
			["2", null],
			["10", null],
		],
	);
});

test("the seek bar shades each stretch by how many students, on average, missed the code typed in it", () => {
	const micro = [
		["char", "a", 1000],
		["char", "b", 2000],
		["code_insert_atomic", "cdef", 3000],
		["char", "g", 4000],
	];
	const cum = [0, 1000, 2000, 3000, 4000];
	const tsToPos = new Map([
		[1000, [{ file: "MAIN", pos: 0 }]],
		[2000, [{ file: "MAIN", pos: 1 }]],
		[
			3000,
			[
				{ file: "MAIN", pos: 2 },
				{ file: "MAIN", pos: 3 },
			],
		],
		[
			3002,
			[
				{ file: "app.js", pos: 0 },
				{ file: "app.js", pos: 1 },
			],
		],
		[4000, [{ file: "MAIN", pos: 4 }]],
		[500, [{ file: "MAIN", pos: 5 }]],
	]);
	const perFile = new Map([
		[
			"MAIN",
			spotsOf([
				[1, 4],
				[2, 4],
				[3, 4],
				[5, 1],
			]),
		],
		[
			"app.js",
			spotsOf([
				[0, 4],
				[1, 4],
			]),
		],
	]);
	assert.deepEqual(
		divergenceSeekShades(perFile, tsToPos, micro, cum, 4),
		[10, 100, 100, 0],
	);
	assert.deepEqual(
		divergenceSeekShades(new Map(), tsToPos, micro, cum, 4),
		[0, 0, 0, 0],
	);
	assert.deepEqual(
		divergenceSeekShades(perFile, tsToPos, [], [0], 4),
		[0, 0, 0, 0],
	);
});

test("a real log pauses at its teacher questions and at each go-to once", () => {
	const ev = [
		{ timestamp: 1, move_to: "index.html" },
		{ timestamp: 2, code_insert: "<p>" },
		{ timestamp: 3, char: "a" },
		{ timestamp: 4, interaction: "teacher-question", info: "Why?" },
		{ timestamp: 5, interaction: "student-question", info: "How?" },
		{ timestamp: 6, move_to: "MAIN" },
		{ timestamp: 7, move_to: "⚓1⚓" },
		{ timestamp: 8, char: "b" },
		{ timestamp: 9, move_to: "DEV" },
	];
	const notes = withLogNotes(ev).filter((e) => e.note != null);
	assert.deepEqual(notes, [
		{ timestamp: 4, note: "Why?", note_kind: "question" },
		{ timestamp: 6, note: "Go to Main Editor → ⚓1⚓", note_kind: "go-to" },
		{ timestamp: 9, note: "Go to Dev Tools", note_kind: "go-to" },
	]);
	const out = withLogNotes(ev);
	assert.equal(out.length, ev.length + 3);
	assert.equal(out[out.findIndex((e) => e.note === "Why?") + 1], ev[3]);
});

test("a log that already has notes keeps exactly those", () => {
	const ev = [
		{ timestamp: 1, note: "n", note_kind: "note" },
		{ timestamp: 2, char: "a" },
		{ timestamp: 3, move_to: "DEV" },
	];
	assert.equal(withLogNotes(ev), ev);
});

test("the editor shades a character by percentage, tabs included", () => {
	globalThis.escHtml = (c) => c.replace(/</g, "&lt;");
	const {
		renderEditorHtml,
	} = require("../lesson_tools/shared/simulator-highlight.js");
	const state = { text: "ab\t", cursor: -1, charTs: [1, 2, 3] };
	const mix = (p) =>
		`background:color-mix(in srgb, var(--clr-red) ${p}%, transparent)`;
	assert.equal(
		renderEditorHtml(state, false, "none", [0, 40, 40]),
		`a<span style="${mix(40)}">b</span><span class="vis-tab" style="${mix(40)}">    </span>`,
	);
	assert.equal(
		renderEditorHtml(state, false, "none"),
		'ab<span class="vis-tab">    </span>',
	);
	assert.equal(
		renderEditorHtml(
			{ text: "ab", cursor: 2, charTs: [1, 2] },
			true,
			"none",
			null,
			1,
		),
		'a<span class="vis-anchor"></span>b<span class="vis-cursor">|</span>',
	);
});

test("a go-to into the developer tools is recognized from the moves after its note", () => {
	const micro = [
		["note", "Go to Dev Tools: check", 0, 0, "go-to"],
		["switch_editor", "dev"],
		["char", "x"],
		["note", "Go to app.js", 0, 0, "go-to"],
		["switch_file", "app.js"],
		["move_anchor", "3"],
		["char", "y"],
		["note", "Go to Main Editor", 0, 0, "go-to"],
		["switch_editor", "main"],
	];
	assert.equal(goToTargetsDev(micro, 0), true);
	assert.equal(goToTargetsDev(micro, 3), false);
	assert.equal(goToTargetsDev(micro, 7), false);
});
