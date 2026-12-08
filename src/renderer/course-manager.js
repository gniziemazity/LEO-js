const fs = require("fs");
const path = require("path");
const LessonManager = require("./lesson-manager");
const { assignAlterEgos, ALTER_EGO_POOL } = require("../shared/alter-egos");
const { readTextFileSync } = require("../shared/encoding");
const { writeFileAtomicSync } = require("../shared/atomic-write");
const { PLAN_EXT_RE, planName } = require("../shared/plan-name");
const { parseStudentId } = require("../shared/interaction-view");
const { isDirectory } = require("../shared/start-folder");
const { COURSE_META_FILE } = require("../shared/lesson-folder");

const STUDENTS_CSV = "students.csv";
const ALTER_EGO_FILE = "alter-egos.txt";
const STUDENTS_HEADER = "Student ID;Student Name;Student Number;Alter Ego";
const COURSE_DIRS = ["plans", "lessons", "assignments"];
const INVALID_FS_CHARS = /[<>:"/\\|?*\x00-\x1f]/g;

class CourseManager {
	constructor() {
		this.rootPath = "";
		this.name = "";
		this.lastPlan = "";
	}

	isOpen() {
		return !!this.rootPath;
	}

	close() {
		this.rootPath = "";
		this.name = "";
		this.lastPlan = "";
	}

	getName() {
		return this.name;
	}

	plansDir() {
		return path.join(this.rootPath, "plans");
	}

	defaultPlanPath(fileName) {
		return path.join(this.plansDir(), fileName);
	}

	_metaPath() {
		return path.join(this.rootPath, COURSE_META_FILE);
	}

	_studentsCsvPath() {
		return path.join(this.rootPath, STUDENTS_CSV);
	}

	_ensureDirs() {
		for (const dir of COURSE_DIRS) {
			fs.mkdirSync(path.join(this.rootPath, dir), { recursive: true });
		}
		fs.mkdirSync(path.join(this.plansDir(), "images"), { recursive: true });
	}

	create(rootPath, name) {
		fs.mkdirSync(rootPath, { recursive: true });
		this.rootPath = rootPath;
		this.name = name || path.basename(rootPath);
		this.lastPlan = "";
		this._ensureDirs();
		this.saveCourseMeta();
	}

	open(rootPath) {
		if (!isDirectory(rootPath)) {
			throw new Error("Folder does not exist");
		}
		const hasStructure = COURSE_DIRS.some((dir) =>
			fs.existsSync(path.join(rootPath, dir)),
		);
		const metaPath = path.join(rootPath, COURSE_META_FILE);
		if (!hasStructure && !fs.existsSync(metaPath)) {
			throw new Error(
				"Missing plans/lessons/assignments folders and .leo-course",
			);
		}
		this.rootPath = rootPath;
		try {
			const meta = this._readMeta();
			this.name = meta.name || path.basename(rootPath);
			this.lastPlan = meta.lastPlan || "";
			this._ensureDirs();
		} catch (e) {
			this.close();
			throw e;
		}
	}

	_readMeta() {
		try {
			const parsed = JSON.parse(fs.readFileSync(this._metaPath(), "utf8"));
			return parsed && typeof parsed === "object" ? parsed : {};
		} catch {
			return {};
		}
	}

	saveCourseMeta() {
		const meta = { name: this.name };
		if (this.lastPlan) meta.lastPlan = this.lastPlan;
		fs.writeFileSync(
			this._metaPath(),
			JSON.stringify(meta, null, 2) + "\n",
			"utf8",
		);
	}

	setLastPlan(planName) {
		if (this.lastPlan === planName) return false;
		this.lastPlan = planName;
		this.saveCourseMeta();
		return true;
	}

	planToOpen() {
		const plans = this.listPlans();
		if (!plans.length) return null;
		if (this.lastPlan) {
			const match = plans.find((p) => p.name === this.lastPlan);
			if (match) return match.path;
		}
		return plans[0].path;
	}

	_safeName(name) {
		return name.replace(INVALID_FS_CHARS, "").trim().replace(/\.+$/, "");
	}

	ensurePlanFolders(planName) {
		const safe = this._safeName(planName);
		fs.mkdirSync(path.join(this.rootPath, "lessons", safe), {
			recursive: true,
		});
		fs.mkdirSync(path.join(this.rootPath, "assignments", safe), {
			recursive: true,
		});
	}

	addPlan(planName, sourceFilePath = null) {
		const safe = this._safeName(planName);
		if (!safe) throw new Error("Invalid plan name");
		const srcExt = sourceFilePath
			? path.extname(sourceFilePath).toLowerCase()
			: "";
		const ext = srcExt === ".json" ? ".json" : ".leo";
		const planPath = path.join(this.plansDir(), `${safe}${ext}`);
		let content;
		if (sourceFilePath) {
			content = fs.readFileSync(sourceFilePath, "utf8");
			let parsed = null;
			try {
				parsed = JSON.parse(content);
			} catch {
				parsed = null;
			}
			if (!Array.isArray(parsed)) {
				throw new Error("Source file is not a valid LEO plan");
			}
		} else {
			content = JSON.stringify(LessonManager.defaultBlocks(), null, 2);
		}
		fs.writeFileSync(planPath, content, "utf8");
		this.ensurePlanFolders(safe);
		return planPath;
	}

	isInPlans(filePath) {
		const fileDir = path.resolve(path.dirname(filePath));
		const plansDir = path.resolve(this.plansDir());
		return process.platform === "win32"
			? fileDir.toLowerCase() === plansDir.toLowerCase()
			: fileDir === plansDir;
	}

	listPlans() {
		const dir = this.plansDir();
		if (!fs.existsSync(dir)) return [];
		return fs
			.readdirSync(dir)
			.filter((f) => PLAN_EXT_RE.test(f))
			.sort((a, b) => a.localeCompare(b))
			.map((f) => ({
				name: planName(f),
				path: path.join(dir, f),
			}));
	}

	_readRoster(csvText) {
		const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
		if (!lines.length) return null;
		const header = lines[0].split(";").map((h) => h.trim());
		const nameIdx = header.indexOf("Student Name");
		if (nameIdx === -1) return null;
		const idIdx = header.indexOf("Student ID");
		const alterIdx = header.indexOf("Alter Ego");
		const rows = [];
		const seen = new Set();
		for (const line of lines.slice(1)) {
			const fields = line.split(";");
			const name = (fields[nameIdx] || "").trim();
			if (!name) continue;
			const id =
				idIdx === -1 ? rows.length + 1 : parseStudentId(fields[idIdx]);
			if (id === null || seen.has(id)) continue;
			seen.add(id);
			const alterEgo =
				alterIdx === -1 ? "" : (fields[alterIdx] || "").trim();
			rows.push({ id, name, alterEgo, line });
		}
		return { headerLine: lines[0], header, idIdx, nameIdx, alterIdx, rows };
	}

	_parseStudentNames(csvText) {
		const roster = this._readRoster(csvText);
		if (!roster) return [];
		const names = [];
		for (const { id, name } of roster.rows) names[id - 1] = name;
		return Array.from(names, (name) => name ?? null);
	}

	getStudentNames() {
		const csvPath = this._studentsCsvPath();
		if (!fs.existsSync(csvPath)) return [];
		try {
			return this._parseStudentNames(readTextFileSync(csvPath));
		} catch {
			return [];
		}
	}

	readStudentsRaw() {
		return this.getStudentNames()
			.filter((name) => name != null)
			.join("\n");
	}

	_existingRoster() {
		const csvPath = this._studentsCsvPath();
		const roster =
			(fs.existsSync(csvPath) &&
				this._readRoster(readTextFileSync(csvPath))) ||
			this._readRoster(STUDENTS_HEADER);
		if (roster.idIdx !== -1) return roster;
		const shift = (idx) => (idx === -1 ? -1 : idx + 1);
		return {
			headerLine: "Student ID;" + roster.headerLine,
			header: ["Student ID", ...roster.header],
			idIdx: 0,
			nameIdx: shift(roster.nameIdx),
			alterIdx: shift(roster.alterIdx),
			rows: roster.rows.map((row) => ({
				...row,
				line: `${row.id};${row.line}`,
			})),
		};
	}

	writeStudentsCsv(pastedText) {
		const wanted = pastedText
			.split(/\r?\n/)
			.map((l) => l.trim())
			.filter(Boolean);
		const roster = this._existingRoster();

		const unclaimed = new Map();
		for (const name of wanted)
			unclaimed.set(name, (unclaimed.get(name) || 0) + 1);
		const kept = roster.rows.filter((row) => {
			const left = unclaimed.get(row.name) || 0;
			if (!left) return false;
			unclaimed.set(row.name, left - 1);
			return true;
		});
		const added = [...unclaimed]
			.flatMap(([name, left]) => Array(left).fill(name))
			.sort((a, b) => a.localeCompare(b));

		let nextId = Math.max(0, ...roster.rows.map((row) => row.id)) + 1;
		const assigned = assignAlterEgos(
			added,
			kept.map((row) => row.alterEgo).filter(Boolean),
		);
		const fresh = assigned.map(({ name, alterEgo }) => {
			const fields = roster.header.map(() => "");
			fields[roster.idIdx] = String(nextId);
			fields[roster.nameIdx] = name;
			if (roster.alterIdx !== -1) fields[roster.alterIdx] = alterEgo;
			return { id: nextId++, line: fields.join(";") };
		});

		const rows = [...kept, ...fresh].sort((a, b) => a.id - b.id);
		const csv =
			"﻿" +
			[roster.headerLine, ...rows.map((row) => row.line)].join("\r\n") +
			"\r\n";
		writeFileAtomicSync(this._studentsCsvPath(), csv);
		fs.writeFileSync(
			path.join(this.rootPath, ALTER_EGO_FILE),
			ALTER_EGO_POOL.join("\n") + "\n",
			"utf8",
		);
		return { count: rows.length };
	}
}

module.exports = CourseManager;
