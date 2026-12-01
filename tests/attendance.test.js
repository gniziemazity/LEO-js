"use strict";

const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const InteractionView = require("../src/shared/interaction-view");
const LEOBroadcastServer = require("../src/main/websocket-server");
const CourseManager = require("../src/renderer/course-manager");
const LogManager = require("../src/renderer/log-manager");
const { buildRemote } = require("./helpers/remote-dom.js");

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "leo-attendance-"));
after(() => fs.rmSync(ROOT, { recursive: true, force: true }));

let courseSeq = 0;
function course(csv) {
	const dir = path.join(ROOT, `course-${++courseSeq}`);
	fs.mkdirSync(dir, { recursive: true });
	if (csv != null)
		fs.writeFileSync(path.join(dir, "students.csv"), csv, "utf8");
	const cm = new CourseManager();
	cm.rootPath = dir;
	return cm;
}

const readCsv = (cm) =>
	fs.readFileSync(path.join(cm.rootPath, "students.csv"), "utf8");

test("a card or CSV id is a bare integer from 1 to 9999", () => {
	const { parseStudentId } = InteractionView;
	assert.equal(parseStudentId("17"), 17);
	assert.equal(parseStudentId(" 3 "), 3);
	assert.equal(parseStudentId("007"), 7);
	for (const bad of ["0", "-2", "1.5", "10000", "", "abc", "12a", null]) {
		assert.equal(parseStudentId(bad), null, `${bad} is not an id`);
	}
	assert.equal(
		parseStudentId("https://192.168.1.5:8080/?t=abc"),
		null,
		"the projected remote-URL QR is not a student card",
	);
});

test("present limits the student lists, alphabetically, skipping roster gaps", () => {
	const students = ["Zoe", "ada", null, "Mo"];
	const names = (idxs) => idxs.map((i) => students[i]);
	assert.deepEqual(
		names(InteractionView.presentIndexes(students, null)),
		["ada", "Mo", "Zoe"],
		"no attendance taken means everyone",
	);
	assert.deepEqual(
		names(InteractionView.presentIndexes(students, [4, 1, 3])),
		["Mo", "Zoe"],
		"id 3 has no student and is ignored",
	);
	assert.equal(InteractionView.studentCount(students), 3);
	assert.deepEqual(
		InteractionView.askerChoices(students, "Ms. Lee", [2]).map(
			(c) => c.label,
		),
		["Ms. Lee", "ada"],
		"the teacher can always ask",
	);
});

test("rosterIds keeps unique ids that name a student, in order", () => {
	const students = ["A", null, "C"];
	assert.deepEqual(
		InteractionView.rosterIds([3, 1, 3, 2, 9, 0], students),
		[1, 3],
	);
	assert.deepEqual(InteractionView.rosterIds("1,2", students), []);
});

const clientArgs = (type, data) => {
	const emitted = [];
	LEOBroadcastServer.prototype.handleClientMessage.call(
		{ emit: (...a) => emitted.push(a) },
		{ type, data },
	);
	return emitted[0];
};

test("set-present from the phone is sanitized to a list of integer ids", () => {
	assert.deepEqual(
		clientArgs("set-present", {
			ids: [3, 3, 1, "2", 0, -1, 1.5, 10000, 99, { id: 4 }],
		}),
		["client-set-present", [1, 3, 99]],
	);
	assert.deepEqual(clientArgs("set-present", { ids: null }), [
		"client-set-present",
		null,
	]);
	assert.deepEqual(clientArgs("set-present", { ids: "1,2" }), [
		"client-set-present",
		[],
	]);
	assert.deepEqual(clientArgs("set-present", {}), ["client-set-present", []]);
	for (const type of ["show-attendance", "hide-attendance"]) {
		assert.deepEqual(
			clientArgs(type, { ids: [1] }),
			["client-" + type],
			"nothing the phone adds crosses",
		);
	}
	assert.equal(
		LEOBroadcastServer.idList(Array.from({ length: 5000 }, (_, i) => i + 1))
			.length,
		2000,
		"a huge list is capped",
	);
});

function fakeServer(students) {
	const server = Object.create(LEOBroadcastServer.prototype);
	server.currentState = { students, present: null };
	server.sent = [];
	server.events = [];
	server.broadcast = (m) => server.sent.push(m);
	server.emit = (...a) => server.events.push(a);
	return server;
}

const presentMessages = (server) =>
	server.sent.filter((m) => m.type === "present").map((m) => m.data.present);

test("the host stores the present list, tells every phone and the renderer", () => {
	const server = fakeServer(["Ana", "Bo", null, "Cy"]);
	server.setPresent([4, 3, 1, 1]);
	assert.deepEqual(server.currentState.present, [1, 4]);
	assert.deepEqual(presentMessages(server), [[1, 4]]);
	assert.deepEqual(server.events, [["present-changed", [1, 4]]]);

	server.setPresent([3]);
	assert.equal(
		server.currentState.present,
		null,
		"no real student: not taken",
	);
	server.setPresent(null);
	assert.equal(server.currentState.present, null);
});

test("students found later join the present list, once attendance was taken", () => {
	const server = fakeServer(["Ana", "Bo", "Cy"]);
	server.addPresent([2]);
	assert.equal(
		server.currentState.present,
		null,
		"not taken: everyone counts already, so no list is started",
	);

	server.setPresent([1]);
	server.sent.length = 0;
	server.addPresent([1, 3, 7]);
	assert.deepEqual(server.currentState.present, [1, 3], "7 names nobody");
	server.addPresent([3, 1]);
	assert.deepEqual(
		presentMessages(server),
		[[1, 3]],
		"nobody new: nothing is sent",
	);
});

test("a roster change keeps only present ids that still name the same student", () => {
	const server = fakeServer(["Ana", "Bo", "Cy"]);
	server.setPresent([1, 3]);
	server.sent.length = 0;

	server.updateStudents(["Ana", "Bo", "Cy"]);
	assert.deepEqual(server.currentState.present, [1, 3]);
	assert.deepEqual(
		presentMessages(server),
		[],
		"the same roster changes nothing",
	);

	server.updateStudents(["Ana", "Bo", "Cy", "Di"]);
	assert.deepEqual(
		server.currentState.present,
		[1, 3],
		"a new student keeps it",
	);

	server.updateStudents(["Eve", "Fay", "Gus"]);
	assert.equal(server.currentState.present, null, "another course resets it");
	assert.deepEqual(presentMessages(server), [null]);
});

test("a question that carries the roster applies the same rule", () => {
	const server = fakeServer(["Ana", "Bo"]);
	server.setPresent([2]);
	server.broadcastQuestionStarted("q?", ["Ana", "Ben"], null, []);
	assert.equal(server.currentState.present, null);
});

test("ids come from the Student ID column, with gaps where no row uses an id", () => {
	const cm = course(
		"Student ID;Student Name;Student Number;Alter Ego\r\n" +
			"5;Zoe;111;Batman\r\n2;Ana;222;Robin\r\nx;Bad;;\r\n2;Dup;;\r\n7;;;\r\n",
	);
	assert.deepEqual(cm.getStudentNames(), [null, "Ana", null, null, "Zoe"]);
	assert.equal(cm.readStudentsRaw(), "Ana\nZoe");
});

test("a CSV without a Student ID column falls back to row order", () => {
	const cm = course("Student Name;Student Number\nZoe;1\n\nAna;2\n");
	assert.deepEqual(cm.getStudentNames(), ["Zoe", "Ana"]);
});

test("saving the roster keeps every existing row and appends new names", () => {
	const header = "Student ID;Student Name;Student Number;Alter Ego;Category";
	const cm = course(
		"﻿" +
			[
				header,
				"1;Bea;100;Batman;",
				"2;Ana;200;Robin;Excluded",
				"3;Cid;300;Joker;",
			].join("\r\n") +
			"\r\n",
	);
	const { count } = cm.writeStudentsCsv("Ana\n Cid \nDan\n\nAbe\n");
	assert.equal(count, 4);

	const lines = readCsv(cm).replace(/^﻿/, "").trimEnd().split("\r\n");
	assert.equal(lines[0], header, "the header is kept");
	assert.equal(lines[1], "2;Ana;200;Robin;Excluded", "kept verbatim");
	assert.equal(lines[2], "3;Cid;300;Joker;", "kept verbatim");
	const fresh = lines.slice(3).map((l) => l.split(";"));
	assert.deepEqual(
		fresh.map((f) => [f[0], f[1], f.length]),
		[
			["4", "Abe", 5],
			["5", "Dan", 5],
		],
		"new students get the ids after the highest one, Bea's 1 is not reused",
	);
	for (const f of fresh) {
		assert.ok(f[3], "a new student gets an alter ego");
		assert.ok(!["Robin", "Joker"].includes(f[3]), "not one already in use");
	}
	assert.deepEqual(cm.getStudentNames(), [null, "Ana", "Cid", "Abe", "Dan"]);
});

test("a first save numbers the class alphabetically from 1", () => {
	const cm = course(null);
	cm.writeStudentsCsv("Zoe\nAna\nMo\n");
	assert.deepEqual(cm.getStudentNames(), ["Ana", "Mo", "Zoe"]);
	assert.match(
		readCsv(cm),
		/^﻿Student ID;Student Name;Student Number;Alter Ego\r\n1;Ana;;/,
	);
});

test("saving a roster that had no id column gives every row its current id", () => {
	const cm = course("Student Name;Student Number\r\nZoe;1\r\nAna;2\r\n");
	cm.writeStudentsCsv("Zoe\nAna\nBo\n");
	assert.deepEqual(cm.getStudentNames(), ["Zoe", "Ana", "Bo"]);
	assert.match(readCsv(cm), /\r\n1;Zoe;1\r\n2;Ana;2\r\n3;Bo;\r\n$/);
});

test("every new lesson log gets the attendance written into it again", () => {
	const plan = path.join(ROOT, "plan.leo");
	fs.writeFileSync(plan, "{}");
	const log = new LogManager();
	log.onInitialized = () => log.addEntry({ attendance: [2, 5] });
	log.initialize(plan);
	assert.deepEqual(
		log.keyPressLog.map((e) => e.attendance),
		[[2, 5]],
	);
	log.finalize();
});

const studentBtnTexts = (grid) =>
	grid
		.querySelectorAll(".popup-student-btn")
		.filter((b) => !b.classList.contains("popup-action-btn"))
		.map((b) => b.textContent);

test("the phone's question grid and asker list show only present students", () => {
	const ctx = buildRemote();
	ctx.api.setStudents(["Zoe", "ada", null, "Mo"]);
	ctx.api.setPresent([1, 4]);
	ctx.api.showQuestionOverlay("q?", ["Zoe", "ada", null, "Mo"], null, null);
	assert.deepEqual(studentBtnTexts(ctx.nodes.qGrid), ["Mo", "Zoe", "Teacher"]);

	ctx.api.handleInteractionBtn("student-question");
	const select = ctx.nodes.iAskerRow.children[0].children[0];
	assert.deepEqual(
		select.children.map((o) => o.textContent),
		["Teacher", "Mo", "Zoe"],
	);
});

test("the header button needs a roster and counts the present students", () => {
	const ctx = buildRemote();
	const btn = ctx.nodes.attendanceBtn;
	const count = ctx.nodes.attendanceCount;
	ctx.api.setStudents([]);
	assert.equal(btn.disabled, true);
	ctx.api.setStudents(["Ana", "Bo", null, "Cy"]);
	assert.equal(btn.disabled, false);
	assert.equal(count.textContent, "", "no count before attendance is taken");
	ctx.api.setPresent([1, 4]);
	assert.equal(count.textContent, "2/3", "a gap in the roster is nobody");
	ctx.api.setPresent(null);
	assert.equal(count.textContent, "");
});

const scanChip = (ctx, name) =>
	ctx.nodes.scGrid.children.find((b) => b.textContent === name);
const presentSent = (ctx) =>
	ctx.sent.filter((m) => m.type === "set-present").map((m) => m.data);
const ticked = (ctx) =>
	ctx.nodes.scGrid.children
		.filter((b) => b.classList.contains("scan-present"))
		.map((b) => b.textContent);

test("opening the scanner puts the list on the screen, and every change is saved at once", () => {
	const ctx = buildRemote();
	ctx.api.setStudents(["Zoe", "ada", null, "Mo"]);
	ctx.api.setPresent([4]);
	ctx.api.openScanner();
	assert.ok(ctx.nodes.scanOverlay.classList.contains("active"));
	assert.ok(ctx.nodes.scanKeys.classList.contains("visible"), "the top bar");
	assert.deepEqual(ctx.sent, [{ type: "show-attendance", data: {} }]);

	ctx.api.scanApplyReads([
		{ text: "2" },
		{ text: "4" },
		{ text: "3" },
		{ text: "https://example.org" },
	]);
	assert.equal(ctx.nodes.scStatus.textContent, "", "no count of the cards");
	assert.deepEqual(
		ctx.nodes.scGrid.children.map((b) => b.textContent),
		["ada", "Mo", "Zoe"],
		"names only, alphabetical",
	);
	assert.deepEqual(ticked(ctx), ["ada", "Mo"]);
	assert.deepEqual(
		presentSent(ctx),
		[{ ids: [2, 4] }],
		"saved without a Save",
	);

	scanChip(ctx, "Zoe").onclick();
	ctx.api.scanApplyReads([{ text: "4" }]);
	assert.deepEqual(
		presentSent(ctx),
		[{ ids: [2, 4] }, { ids: [1, 2, 4] }],
		"a photo that changes nothing sends nothing",
	);

	for (const name of ["ada", "Mo", "Zoe"]) scanChip(ctx, name).onclick();
	assert.deepEqual(
		presentSent(ctx).at(-1),
		{ ids: [] },
		"nobody ticked is the same as not taken",
	);

	ctx.api.closeActiveOverlay();
	assert.deepEqual(ctx.sent.at(-1), { type: "hide-attendance", data: {} });
	assert.ok(!ctx.nodes.scanKeys.classList.contains("visible"));
});

test("Absent: everyone whose card is not left on the desk is present", () => {
	const ctx = buildRemote();
	ctx.api.setStudents(["Ana", "Bo", "Cy", "Di", null, "Fay"]);
	ctx.api.openScanner();
	assert.equal(ctx.nodes.scanModeLabel.textContent, "Present");
	ctx.api.scanToggleMode();
	assert.equal(ctx.nodes.scanModeLabel.textContent, "Absent");
	assert.deepEqual(ticked(ctx), [], "before a photo it only sets the mode");
	assert.deepEqual(presentSent(ctx), []);

	ctx.api.scanApplyReads([{ text: "2" }, { text: "5" }]);
	assert.deepEqual(
		ticked(ctx),
		["Ana", "Cy", "Di", "Fay"],
		"the first desk photo starts from the whole class",
	);

	ctx.api.scanApplyReads([{ text: "4" }]);
	assert.deepEqual(
		ticked(ctx),
		["Ana", "Cy", "Fay"],
		"a second photo of the rest of the desk takes more away",
	);

	scanChip(ctx, "Di").onclick();
	assert.deepEqual(
		ticked(ctx),
		["Ana", "Cy", "Di", "Fay"],
		"a tap still adds",
	);
	assert.deepEqual(presentSent(ctx).at(-1), { ids: [1, 3, 4, 6] });

	ctx.api.closeActiveOverlay();
	ctx.api.setPresent([1]);
	ctx.api.openScanner();
	assert.equal(
		ctx.nodes.scanModeLabel.textContent,
		"Present",
		"every session starts with cards held up",
	);
	ctx.api.scanToggleMode();
	assert.deepEqual(ticked(ctx), ["Ana"], "no photo yet in this session");
	ctx.api.scanApplyReads([{ text: "1" }]);
	assert.deepEqual(
		ticked(ctx),
		["Bo", "Cy", "Di", "Fay"],
		"reopened later, a desk photo still counts from the whole class",
	);
});

test("after a photo the toggle turns every student over, and the list follows", () => {
	const ctx = buildRemote();
	ctx.api.setStudents(["Ana", "Bo", "Cy"]);
	ctx.api.openScanner();
	ctx.api.scanApplyReads([{ text: "1" }]);
	assert.deepEqual(ticked(ctx), ["Ana"]);

	ctx.api.scanToggleMode();
	assert.equal(ctx.nodes.scanModeLabel.textContent, "Absent");
	assert.deepEqual(
		ticked(ctx),
		["Bo", "Cy"],
		"the card in the photo is absent",
	);
	ctx.api.scanToggleMode();
	assert.deepEqual(ticked(ctx), ["Ana"]);
	assert.deepEqual(presentSent(ctx), [
		{ ids: [1] },
		{ ids: [2, 3] },
		{ ids: [1] },
	]);

	ctx.api.scanReset();
	ctx.api.scanToggleMode();
	assert.deepEqual(ticked(ctx), [], "after Reset there is no photo to turn");
});

test("the camera's shutter names what the toggle says the photo shows", () => {
	const ctx = buildRemote();
	ctx.api.setStudents(["Ana", "Bo"]);
	const opened = [];
	ctx.api.registerPhotoSource({
		open: (overlay) => opened.push(overlay.photoLabel()),
	});
	ctx.api.openScanner();
	ctx.api.scanAddPhoto();
	ctx.api.scanToggleMode();
	ctx.api.scanAddPhoto();
	assert.deepEqual(opened, ["Present", "Absent"]);
});

test("a remote that reconnects with the scanner open puts its list back on the host", () => {
	const ctx = buildRemote();
	ctx.api.setStudents(["Ana", "Bo", "Cy"]);
	ctx.api.openScanner();
	ctx.api.scanApplyReads([{ text: "1" }, { text: "3" }]);
	ctx.sent.length = 0;

	ctx.api.resyncOverlays({ present: [1, 3] });
	assert.deepEqual(
		ctx.sent,
		[{ type: "show-attendance", data: {} }],
		"nothing was lost: only the window is asked for",
	);

	ctx.sent.length = 0;
	ctx.api.resyncOverlays({ present: null });
	assert.deepEqual(ctx.sent, [
		{ type: "show-attendance", data: {} },
		{ type: "set-present", data: { ids: [1, 3] } },
	]);

	ctx.api.closeActiveOverlay();
	ctx.sent.length = 0;
	ctx.api.resyncOverlays({ present: null });
	assert.deepEqual(ctx.sent, [], "a closed scanner sends nothing");
});

test("the scanner and the poll take the whole screen, even from a registered pad", async () => {
	const ctx = buildRemote();
	ctx.api.setStudents(["Ana", "Bo"]);
	let active = 0;
	ctx.api.registerTouchpadMode("glass", {
		modeBtnId: "modeBtnKeyboard",
		activate() {
			active += 1;
		},
		deactivate() {
			active -= 1;
		},
	});
	await ctx.api.setTouchpadMode("glass");
	assert.equal(active, 1);
	ctx.api.openScanner();
	assert.equal(active, 0, "the pad is closed under the scanner");
	await ctx.api.setTouchpadMode("glass");
	assert.equal(active, 0, "and cannot be opened over it");
	ctx.api.closeActiveOverlay();
	await ctx.api.setTouchpadMode("glass");
	assert.equal(active, 1);
	ctx.api.openPoll("q?", [
		{ label: "a)", text: "x" },
		{ label: "b)", text: "y" },
	]);
	assert.equal(active, 0, "the poll takes it too");
});

test("Reset forgets the attendance and leaves the scanner open", () => {
	const ctx = buildRemote();
	ctx.api.setStudents(["Ana", "Bo"]);
	ctx.api.openScanner();
	assert.equal(ctx.nodes.scReset.disabled, true, "nothing to reset yet");

	scanChip(ctx, "Bo").onclick();
	assert.equal(ctx.nodes.scReset.disabled, false);
	ctx.api.scanReset();
	assert.deepEqual(ctx.sent.at(-1), {
		type: "set-present",
		data: { ids: null },
	});
	assert.ok(ctx.nodes.scanOverlay.classList.contains("active"));
	assert.deepEqual(ticked(ctx), []);
	assert.equal(ctx.nodes.scReset.disabled, true);

	scanChip(ctx, "Bo").onclick();
	assert.deepEqual(
		presentSent(ctx).at(-1),
		{ ids: [2] },
		"the same tap after a Reset is saved again",
	);
});

test("opened over a host popup, ✕ closes the scanner and leaves the popup", () => {
	const ctx = buildRemote();
	ctx.api.setAutoTypingActive(true);
	ctx.api.setStudents(["Ana", "Bo"]);
	ctx.api.showQuestionOverlay("q?", ["Ana", "Bo"], null, null);
	ctx.api.openScanner();
	ctx.api.closeActiveOverlay();
	assert.ok(!ctx.nodes.scanOverlay.classList.contains("active"));
	assert.ok(ctx.nodes.questionOverlay.classList.contains("active"));
	assert.equal(
		ctx.sent.filter((m) => m.type === "dismiss-question").length,
		0,
		"the question was not dismissed",
	);
});

test("a second tap on the attendance button leaves the open scanner as it is", () => {
	const ctx = buildRemote();
	ctx.api.setStudents(["Ana", "Bo"]);
	ctx.api.openScanner();
	scanChip(ctx, "Bo").onclick();
	ctx.api.openScanner();
	assert.deepEqual(ticked(ctx), ["Bo"]);
	assert.equal(ctx.sent.filter((m) => m.type === "show-attendance").length, 1);
});
