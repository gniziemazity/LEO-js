"use strict";

const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
	finalizeLesson,
	lessonFolderFor,
} = require("../src/shared/lesson-folder");
const LogManager = require("../src/renderer/log-manager");

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "leo-finalize-"));
after(() => fs.rmSync(ROOT, { recursive: true, force: true }));

let courseNo = 0;
function makeCourse({ meta = true, plan = "part" } = {}) {
	const root = path.join(ROOT, `course${courseNo++}`);
	fs.mkdirSync(path.join(root, "plans", "logs"), { recursive: true });
	if (meta) fs.writeFileSync(path.join(root, ".leo-course"), "{}");
	return { root, ...planIn(root, plan) };
}

function planIn(root, name) {
	const file = path.join(root, "plans", `${name}.leo`);
	fs.writeFileSync(file, "[]");
	return {
		plan: file,
		logs: path.join(root, "plans", "logs"),
		lesson: path.join(root, "lessons", name),
		logName: `${name}.log`,
	};
}

const put = (file, text = "x") => {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, text);
};
const read = (...p) => fs.readFileSync(path.join(...p), "utf8");
const exists = (...p) => fs.existsSync(path.join(...p));

function writeLog(c, minute, events, extra = {}) {
	const stamp = `2026-11-23T10-${String(minute).padStart(2, "0")}-00-000Z`;
	const name = `${path.basename(c.plan, ".leo")}_key_presses_${stamp}.log`;
	const text = JSON.stringify(
		{ lessonFile: c.plan, sessionStart: minute * 60000, ...extra, events },
		null,
		2,
	);
	put(path.join(c.logs, name), text);
	return text;
}

const TAUGHT = [{ timestamp: 1, char: "a" }];
const ATTENDANCE = [{ timestamp: 1, attendance: [1, 2] }];

function listTree(dir) {
	const out = [];
	const walk = (abs, rel) => {
		for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
			const r = rel ? `${rel}/${e.name}` : e.name;
			if (e.isDirectory()) walk(path.join(abs, e.name), r);
			else out.push(r);
		}
	};
	walk(dir, "");
	return out.sort();
}

test("the newest taught log wins over newer ones nobody taught from", () => {
	const c = makeCourse();
	writeLog(c, 1, TAUGHT);
	const taught = writeLog(c, 2, [{ timestamp: 2, code_insert: "x" }]);
	writeLog(c, 3, ATTENDANCE);
	writeLog(c, 4, []);
	writeLog(c, 5, TAUGHT, { artificial: true });
	put(path.join(c.logs, "part_key_presses_2026-11-23T10-06-00-000Z.log"), "{");

	const result = finalizeLesson(c.plan);

	assert.equal(result.log, path.join(c.lesson, c.logName));
	assert.equal(read(c.lesson, c.logName), taught);
});

test("part does not take part_2's logs", () => {
	const c = makeCourse();
	const other = planIn(c.root, "part_2");
	writeLog(other, 1, TAUGHT);

	assert.deepEqual(finalizeLesson(c.plan), { skipped: "no taught log" });
	assert.equal(exists(c.root, "lessons"), false);
	assert.equal(
		finalizeLesson(other.plan).log,
		path.join(other.lesson, "part_2.log"),
	);
});

test("the teacher's code is copied into correct/, and nothing of the pipeline's", () => {
	const c = makeCourse();
	writeLog(c, 1, TAUGHT);
	put(path.join(c.lesson, "index.html"), "<p>taught</p>");
	put(path.join(c.lesson, "src", "app.js"), "let a = 1;");
	put(path.join(c.lesson, "img", "logo.png"), "png");
	put(path.join(c.lesson, "notes.txt"));
	put(path.join(c.lesson, "instructions.html"));
	put(path.join(c.lesson, "diff_marks_leo_star.json"));
	put(path.join(c.lesson, "remarks.xlsx"));
	put(path.join(c.lesson, ".vscode", "settings.json"));
	put(path.join(c.lesson, "node_modules", "dep", "index.js"));
	put(path.join(c.lesson, "src", "node_modules", "dep", "index.js"));
	for (const dir of [
		"students",
		"anon_names",
		"curated",
		"excels",
		"reconstructed",
		"start",
	]) {
		put(path.join(c.lesson, dir, "index.html"));
	}
	put(path.join(c.lesson, "correct", "index.html"), "<p>old</p>");
	put(path.join(c.lesson, "correct", "kept.css"), "kept");

	const result = finalizeLesson(c.plan);

	assert.equal(result.files, 3);
	assert.deepEqual(listTree(path.join(c.lesson, "correct")), [
		"img/logo.png",
		"index.html",
		"kept.css",
		"src/app.js",
	]);
	assert.equal(read(c.lesson, "correct", "index.html"), "<p>taught</p>");
	assert.equal(read(c.lesson, "correct", "kept.css"), "kept");
});

test("with no code in the lesson folder only the log is written", () => {
	const c = makeCourse();
	writeLog(c, 1, TAUGHT);

	assert.equal(finalizeLesson(c.plan).files, 0);
	assert.deepEqual(fs.readdirSync(c.lesson), [c.logName]);
});

test("too many files are not copied, but the log still is", () => {
	const c = makeCourse();
	writeLog(c, 1, TAUGHT);
	for (let i = 0; i <= 1000; i++) put(path.join(c.lesson, "venv", `m${i}.py`));

	const result = finalizeLesson(c.plan);

	assert.deepEqual([result.files, result.tooLarge], [0, true]);
	assert.equal(exists(c.lesson, c.logName), true);
	assert.equal(exists(c.lesson, "correct"), false);
});

test("a second run writes nothing, and a newer taught session replaces the log", () => {
	const c = makeCourse();
	writeLog(c, 1, TAUGHT);
	put(path.join(c.lesson, "index.html"), "first");
	finalizeLesson(c.plan);
	put(path.join(c.lesson, "index.html"), "edited later");
	writeLog(c, 2, ATTENDANCE);

	assert.deepEqual(finalizeLesson(c.plan), { skipped: "up to date" });
	assert.equal(read(c.lesson, "correct", "index.html"), "first");

	const newer = writeLog(c, 3, TAUGHT);
	assert.equal(finalizeLesson(c.plan).files, 1);
	assert.equal(read(c.lesson, c.logName), newer);
	assert.equal(read(c.lesson, "correct", "index.html"), "edited later");
});

test("a graded lesson, a hand-placed log or an unreadable lesson log is left alone", () => {
	const cases = [
		[
			"already graded",
			(c) => put(path.join(c.lesson, "anon_ids", "1", "x.js")),
		],
		["another log", (c) => put(path.join(c.lesson, "class.log"), "{}")],
		[
			"unreadable lesson log",
			(c) => put(path.join(c.lesson, c.logName), "{"),
		],
	];
	for (const [reason, prepare] of cases) {
		const c = makeCourse();
		writeLog(c, 1, TAUGHT);
		put(path.join(c.lesson, "index.html"));
		prepare(c);
		const before = listTree(c.lesson);

		assert.deepEqual(finalizeLesson(c.plan), { skipped: reason });
		assert.deepEqual(listTree(c.lesson), before, reason);
	}
});

test("a plan outside a course is never finalized", () => {
	const loose = path.join(ROOT, "loose");
	put(path.join(loose, "part.leo"), "[]");
	writeLog(
		{ plan: path.join(loose, "part.leo"), logs: path.join(loose, "logs") },
		1,
		TAUGHT,
	);
	assert.equal(lessonFolderFor(path.join(loose, "part.leo")), null);
	assert.deepEqual(finalizeLesson(path.join(loose, "part.leo")), {
		skipped: "not in a course",
	});

	const c = makeCourse({ meta: false });
	writeLog(c, 1, TAUGHT);
	assert.deepEqual(finalizeLesson(c.plan), { skipped: "not in a course" });
	assert.equal(exists(c.root, "lessons"), false);
});

test("LogManager hands the closing plan to onFinalized", () => {
	const a = makeCourse();
	const b = planIn(a.root, "other");
	const closed = [];
	const log = new LogManager();
	log.onFinalized = (p) => closed.push(p);

	log.initialize(a.plan);
	log.initialize(b.plan);
	log.finalize();

	assert.deepEqual(closed, [a.plan, b.plan]);
});

test("a session taught through LogManager lands in the lesson folder when the plan is switched", () => {
	const c = makeCourse();
	const other = planIn(c.root, "other");
	put(path.join(c.lesson, "index.html"), "<p>typed</p>");
	const log = new LogManager();
	log.onFinalized = (p) => p && finalizeLesson(p);

	log.initialize(c.plan);
	log.addEntry({ attendance: [1] });
	log.addEntry({ char: "a" });
	log.initialize(other.plan);

	const data = JSON.parse(read(c.lesson, c.logName));
	assert.deepEqual(
		data.events.map(
			(e) => Object.keys(e).filter((k) => k !== "timestamp")[0],
		),
		["attendance", "char"],
	);
	assert.equal(read(c.lesson, "correct", "index.html"), "<p>typed</p>");
	assert.equal(
		exists(other.lesson),
		false,
		"the plan just opened was not taught",
	);

	log.finalize();
	assert.equal(exists(other.lesson), false);
});
