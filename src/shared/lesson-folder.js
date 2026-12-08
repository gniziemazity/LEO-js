const fs = require("fs");
const path = require("path");
const { writeFileAtomicSync } = require("./atomic-write");
const { planName } = require("./plan-name");

const COURSE_META_FILE = ".leo-course";
const LESSON_FILE_RE =
	/\.(html|htm|css|js|ts|tsx|py|json|png|jpe?g|gif|svg|webp|ico|bmp|mp3|wav|ogg|m4a|aac|flac|mp4|webm|ogv|mov)$/i;
const PIPELINE_DIRS = new Set([
	"students",
	"anon_ids",
	"anon_names",
	"curated",
	"excels",
	"reconstructed",
	"start",
	"correct",
]);
const SKIPPED_ANYWHERE = new Set(["node_modules", "__pycache__"]);
const PIPELINE_FILES = new Set(["instructions.html"]);
const MAX_FILES = 1000;
const MAX_BYTES = 200 * 1024 * 1024;

function lessonFolderFor(planPath) {
	if (!planPath) return null;
	const plansDir = path.dirname(planPath);
	if (path.basename(plansDir).toLowerCase() !== "plans") return null;
	const courseRoot = path.dirname(plansDir);
	if (!fs.existsSync(path.join(courseRoot, COURSE_META_FILE))) return null;
	const lesson = planName(planPath);
	return { courseRoot, lesson, dir: path.join(courseRoot, "lessons", lesson) };
}

function listDir(dir) {
	try {
		return fs.readdirSync(dir, { withFileTypes: true });
	} catch (_) {
		return [];
	}
}

function readLog(file) {
	try {
		const text = fs.readFileSync(file, "utf8");
		const data = JSON.parse(text);
		if (!data || typeof data !== "object" || Array.isArray(data)) return null;
		return { file, text, data };
	} catch (_) {
		return null;
	}
}

function isTaught(data) {
	return (
		!data.artificial &&
		Number.isFinite(data.sessionStart) &&
		Array.isArray(data.events) &&
		data.events.some((e) => e && ("char" in e || "code_insert" in e))
	);
}

function newestTaughtLog(planPath) {
	const logsDir = path.join(path.dirname(planPath), "logs");
	const prefix = `${path.basename(planPath, path.extname(planPath))}_key_presses_`;
	const names = listDir(logsDir)
		.filter(
			(e) =>
				e.isFile() && e.name.startsWith(prefix) && e.name.endsWith(".log"),
		)
		.map((e) => e.name)
		.sort()
		.reverse();
	for (const name of names) {
		const log = readLog(path.join(logsDir, name));
		if (log && isTaught(log.data)) return log;
	}
	return null;
}

function lessonCodeFiles(dir) {
	const found = [];
	const walk = (abs, rel) => {
		for (const entry of listDir(abs)) {
			const name = entry.name;
			if (name.startsWith(".")) continue;
			const childRel = rel ? `${rel}/${name}` : name;
			if (entry.isDirectory()) {
				if (SKIPPED_ANYWHERE.has(name)) continue;
				if (!rel && PIPELINE_DIRS.has(name.toLowerCase())) continue;
				walk(path.join(abs, name), childRel);
			} else if (
				entry.isFile() &&
				LESSON_FILE_RE.test(name) &&
				!/^diff_marks/i.test(name) &&
				!(!rel && PIPELINE_FILES.has(name.toLowerCase()))
			) {
				found.push(childRel);
			}
		}
	};
	walk(dir, "");
	return found;
}

function copyLessonCode(dir) {
	const files = lessonCodeFiles(dir);
	if (files.length > MAX_FILES) return { files: 0, tooLarge: true };
	let total = 0;
	for (const rel of files) {
		total += fs.statSync(path.join(dir, ...rel.split("/"))).size;
		if (total > MAX_BYTES) return { files: 0, tooLarge: true };
	}
	const correct = path.join(dir, "correct");
	for (const rel of files) {
		const target = path.join(correct, ...rel.split("/"));
		fs.mkdirSync(path.dirname(target), { recursive: true });
		fs.copyFileSync(path.join(dir, ...rel.split("/")), target);
	}
	return { files: files.length };
}

function finalizeLesson(planPath) {
	const folder = lessonFolderFor(planPath);
	if (!folder) return { skipped: "not in a course" };
	const log = newestTaughtLog(planPath);
	if (!log) return { skipped: "no taught log" };
	const { dir, lesson } = folder;
	if (fs.existsSync(path.join(dir, "anon_ids"))) {
		return { skipped: "already graded" };
	}
	const logName = `${lesson}.log`;
	const otherLog = listDir(dir).some(
		(e) =>
			e.isFile() &&
			/\.log$/i.test(e.name) &&
			e.name.toLowerCase() !== logName.toLowerCase(),
	);
	if (otherLog) return { skipped: "another log" };
	const target = path.join(dir, logName);
	if (fs.existsSync(target)) {
		const current = readLog(target);
		if (!current || !Number.isFinite(current.data.sessionStart)) {
			return { skipped: "unreadable lesson log" };
		}
		if (current.data.sessionStart >= log.data.sessionStart) {
			return { skipped: "up to date" };
		}
	}
	fs.mkdirSync(dir, { recursive: true });
	writeFileAtomicSync(target, log.text);
	return { log: target, ...copyLessonCode(dir) };
}

module.exports = {
	COURSE_META_FILE,
	LESSON_FILE_RE,
	lessonFolderFor,
	newestTaughtLog,
	finalizeLesson,
};
