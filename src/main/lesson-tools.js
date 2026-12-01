const { BrowserWindow, dialog, shell } = require("electron");
const { spawn, spawnSync } = require("child_process");
const { pathToFileURL } = require("url");
const path = require("path");
const fs = require("fs");
const { copyStartFiles } = require("../shared/start-folder");
const { planName } = require("../shared/plan-name");
const { windowHandles, maximizeVSCode } = require("./vscode-window");

let courseMenuState = { open: false, plans: [], currentPath: "" };

const LESSON_TOOLS = [
	{
		label: "Timeline",
		file: "timeline.html",
		perLesson: true,
		needs: "timeline",
	},
	{ label: "Simulator", file: "simulator.html", perLesson: true, needs: null },
	{
		label: "Students",
		file: "students.html",
		perLesson: true,
		needs: "students",
	},
	{
		label: "Overview",
		file: "overview.html",
		perLesson: false,
		needs: "overview",
	},
];

const SIMULATOR_TOOL = LESSON_TOOLS.find((t) => t.file === "simulator.html");
const SKIPPED_DIRS = new Set(["students", "anon_names", "curated"]);

const lessonToolWindows = new Map();
let simulatorWindow = null;

function getCourseMenuState() {
	return courseMenuState;
}

function setCourseMenuState(payload) {
	courseMenuState = {
		open: !!(payload && payload.open),
		plans: (payload && payload.plans) || [],
		currentPath: (payload && payload.currentPath) || "",
	};
}

function currentCourseContext() {
	const lessonPath = courseMenuState.currentPath;
	if (!lessonPath || !courseMenuState.open) return null;
	const plansDir = path.dirname(lessonPath);
	if (path.basename(plansDir).toLowerCase() !== "plans") return null;
	return {
		courseRoot: path.dirname(plansDir),
		lesson: planName(lessonPath),
	};
}

function lessonDir(ctx) {
	return path.join(ctx.courseRoot, "lessons", ctx.lesson);
}

function lessonWorkspaceFolder() {
	const ctx = currentCourseContext();
	if (!ctx) return null;
	const folder = lessonDir(ctx);
	try {
		fs.mkdirSync(folder, { recursive: true });
	} catch (_) {}
	try {
		copyStartFiles(courseMenuState.currentPath, folder);
	} catch (e) {
		console.error("[LEO] copying the starting code failed:", e);
	}
	return folder;
}

function listDir(dir) {
	try {
		return fs.readdirSync(dir, { withFileTypes: true });
	} catch (_) {
		return [];
	}
}

function isLogFileName(name) {
	return /\.log$/i.test(name);
}

function findLogFiles(dir) {
	const found = [];
	for (const entry of listDir(dir)) {
		if (entry.isFile() && isLogFileName(entry.name)) {
			found.push(path.join(dir, entry.name));
		}
	}
	for (const entry of listDir(path.join(dir, "anon_ids"))) {
		if (entry.isFile() && /^log\.(json|log)$/i.test(entry.name)) {
			found.push(path.join(dir, "anon_ids", entry.name));
		}
	}
	return found;
}

function isRealLog(file) {
	try {
		const data = JSON.parse(fs.readFileSync(file, "utf8"));
		if (Array.isArray(data)) return data.length > 0;
		if (!data || data.artificial) return false;
		const events = data.events || data.keyPresses;
		return Array.isArray(events) && events.length > 0;
	} catch (_) {
		return false;
	}
}

function hasRealLog(dir) {
	return findLogFiles(dir).some(isRealLog);
}

async function listDirAsync(dir) {
	try {
		return await fs.promises.readdir(dir, { withFileTypes: true });
	} catch (_) {
		return [];
	}
}

async function hasRemarksFile(dir, depth = 0) {
	for (const entry of await listDirAsync(dir)) {
		if (entry.isFile() && /remarks.*\.xlsx$/i.test(entry.name)) return true;
		if (
			entry.isDirectory() &&
			depth < 3 &&
			!SKIPPED_DIRS.has(entry.name.toLowerCase()) &&
			(await hasRemarksFile(path.join(dir, entry.name), depth + 1))
		) {
			return true;
		}
	}
	return false;
}

const NO_TOOLS = { timeline: false, students: false, overview: false };
let availability = { ...NO_TOOLS };

async function toolAvailability() {
	const ctx = currentCourseContext();
	if (!ctx) {
		availability = { ...NO_TOOLS };
		return availability;
	}
	const dir = lessonDir(ctx);
	availability = {
		timeline: findLogFiles(dir).length > 0,
		students: await hasRemarksFile(dir),
		overview: fs.existsSync(path.join(ctx.courseRoot, "overview.json")),
	};
	return availability;
}

function cachedToolAvailability() {
	return availability;
}

async function refreshToolAvailability() {
	const was = availability;
	const now = await toolAvailability();
	return (
		was.timeline !== now.timeline ||
		was.students !== now.students ||
		was.overview !== now.overview
	);
}

function openSimulator(notifyRenderer, openTool = openLessonTool) {
	const ctx = currentCourseContext();
	if (ctx && hasRealLog(lessonDir(ctx))) {
		openTool(SIMULATOR_TOOL);
		return;
	}
	notifyRenderer("open-artificial-simulator");
}

const EXTERNAL_APPS = {
	vscode: {
		name: "VSCode",
		candidates: [
			path.join(
				process.env.LOCALAPPDATA || "",
				"Programs/Microsoft VS Code/Code.exe",
			),
			path.join(
				process.env.PROGRAMFILES || "C:/Program Files",
				"Microsoft VS Code/Code.exe",
			),
			path.join(
				process.env["PROGRAMFILES(X86)"] || "C:/Program Files (x86)",
				"Microsoft VS Code/Code.exe",
			),
		],
		fallback: "code",
	},
	chrome: {
		name: "Chrome",
		candidates: [
			path.join(
				process.env.PROGRAMFILES || "C:/Program Files",
				"Google/Chrome/Application/chrome.exe",
			),
			path.join(
				process.env["PROGRAMFILES(X86)"] || "C:/Program Files (x86)",
				"Google/Chrome/Application/chrome.exe",
			),
			path.join(
				process.env.LOCALAPPDATA || "",
				"Google/Chrome/Application/chrome.exe",
			),
		],
		fallback: 'start "" chrome',
	},
};

function launchExternalApp(key, args = []) {
	const cfg = EXTERNAL_APPS[key];
	if (!cfg) return;
	const exe = cfg.candidates.find((p) => p && fs.existsSync(p));
	const onError = () =>
		dialog.showErrorBox("LEO", `Could not launch ${cfg.name}.`);
	try {
		let child;
		if (exe) {
			child = spawn(exe, args, { detached: true, stdio: "ignore" });
		} else {
			const line = [
				cfg.fallback,
				...args.map((a) => (a.startsWith("-") ? a : `"${a}"`)),
			].join(" ");
			child = spawn(line, { detached: true, stdio: "ignore", shell: true });
		}
		child.on("error", onError);
		child.unref();
	} catch (_) {
		onError();
	}
}

async function launchVSCode() {
	const folder = lessonWorkspaceFolder();
	const before = await windowHandles();
	launchExternalApp("vscode", folder ? [folder] : []);
	try {
		await maximizeVSCode({
			before,
			folderName: folder ? path.basename(folder) : null,
		});
	} catch (e) {
		console.error("[LEO] maximizing VSCode failed:", e);
	}
}

function folderUrl(folder) {
	const href = pathToFileURL(folder).href;
	return href.endsWith("/") ? href : href + "/";
}

function launchChrome() {
	const folder = lessonWorkspaceFolder();
	launchExternalApp("chrome", folder ? [folderUrl(folder)] : []);
}

let _pythonCmd = null;
function resolvePython() {
	if (_pythonCmd) return _pythonCmd;
	for (const cmd of ["python", "python3", "py"]) {
		try {
			const r = spawnSync(cmd, ["--version"], { encoding: "utf8" });
			if (!r.error && r.status === 0) {
				_pythonCmd = cmd;
				return cmd;
			}
		} catch (e) {}
	}
	_pythonCmd = "python";
	return _pythonCmd;
}

const {
	PORT: _LESSON_TOOLS_PORT,
	ensureServer,
} = require("../../lesson_tools/server-launch");
const _GRADES_SESSION_FILE = path.join(
	__dirname,
	"../../lesson_tools/.grades_session.json",
);

function writeGradesSession(folder) {
	try {
		fs.writeFileSync(
			_GRADES_SESSION_FILE,
			JSON.stringify({ folder }),
			"utf8",
		);
	} catch (_) {}
}

let _settingsManager = null;

function setSettingsManager(settingsManager) {
	_settingsManager = settingsManager;
}

function noteColors() {
	const c = _settingsManager && _settingsManager.get("colors");
	if (!c) return null;
	return {
		note: c.noteColor,
		question: c.questionColor,
		goTo: c.goToColor,
		goToText: c.goToTextColor,
		image: c.imageColor,
	};
}

function pushNoteColors(win) {
	const colors = noteColors();
	if (!colors || win.isDestroyed()) return;
	win.webContents
		.executeJavaScript(
			`window.__leoApplyNoteColors && window.__leoApplyNoteColors(${JSON.stringify(colors)});`,
		)
		.catch(() => {});
}

function lessonToolUrl(tool) {
	const ctx = currentCourseContext();
	if (ctx) writeGradesSession(ctx.courseRoot);
	const params = new URLSearchParams();
	if (ctx && tool.perLesson) {
		params.set("lesson", ctx.lesson);
		params.set("group", "lessons");
	}
	const qs = params.toString();
	return `http://127.0.0.1:${_LESSON_TOOLS_PORT}/${tool.file}${qs ? "?" + qs : ""}`;
}

const _LESSON_TOOL_PAGES = new Set([
	"timeline.html",
	"simulator.html",
	"students.html",
	"differentiator.html",
	"overview.html",
]);

function isLessonToolPageUrl(url) {
	try {
		const u = new URL(url);
		return (
			u.hostname === "127.0.0.1" &&
			String(u.port) === String(_LESSON_TOOLS_PORT) &&
			_LESSON_TOOL_PAGES.has(u.pathname.replace(/^\//, "").toLowerCase())
		);
	} catch (_) {
		return false;
	}
}

function isLessonToolSender(event) {
	const sender = event && event.sender;
	const frame = event && event.senderFrame;
	if (!sender || !frame || frame.parent) return false;
	const known = [...lessonToolWindows.values()].some(
		({ win }) => !win.isDestroyed() && win.webContents === sender,
	);
	return known && isLessonToolPageUrl(frame.url);
}

function isDevToolsShortcut(input) {
	if (input.type !== "keyDown") return false;
	const mod = process.platform === "darwin" ? input.meta : input.control;
	return !!mod && (input.key === "i" || input.key === "I");
}

function enableDevToolsShortcut(win) {
	win.webContents.on("before-input-event", (e, input) => {
		if (!isDevToolsShortcut(input)) return;
		win.webContents.toggleDevTools();
		e.preventDefault();
	});
}

function lessonToolPage(url) {
	return new URL(url).pathname.replace(/^\//, "").toLowerCase();
}

function showsSimulator(win) {
	try {
		return lessonToolPage(win.webContents.getURL()) === SIMULATOR_TOOL.file;
	} catch (_) {
		return false;
	}
}

function lessonToolLabel(file) {
	const tool = LESSON_TOOLS.find((t) => t.file === file);
	if (tool) return tool.label;
	const name = file.replace(/\.html$/, "");
	return name.charAt(0).toUpperCase() + name.slice(1);
}

function wireLessonToolNav(win, file) {
	enableDevToolsShortcut(win);
	win.webContents.setWindowOpenHandler(({ url, frameName }) => {
		if (isLessonToolPageUrl(url)) {
			setImmediate(() => {
				if (frameName && !frameName.startsWith("_")) {
					const page = lessonToolPage(url);
					showToolWindow(page, lessonToolLabel(page), url);
				} else if (!win.isDestroyed()) win.loadURL(url);
			});
		} else if (/^https?:\/\//i.test(url)) {
			shell.openExternal(url);
		}
		return { action: "deny" };
	});
	win.webContents.on("did-navigate", (_e, navUrl) => {
		const entry = lessonToolWindows.get(file);
		if (entry && entry.win === win) entry.url = navUrl;
	});
	win.webContents.on("did-finish-load", () => {
		if (showsSimulator(win)) pushNoteColors(win);
	});
	const nav = () => win.webContents.navigationHistory;
	win.on("app-command", (_e, cmd) => {
		if (cmd === "browser-backward" && nav().canGoBack()) nav().goBack();
		else if (cmd === "browser-forward" && nav().canGoForward())
			nav().goForward();
	});
	win.webContents.on("before-input-event", (_e, input) => {
		if (input.type !== "keyDown" || !input.alt) return;
		if (input.key === "ArrowLeft" && nav().canGoBack()) nav().goBack();
		else if (input.key === "ArrowRight" && nav().canGoForward())
			nav().goForward();
	});
}

function ensureLessonToolsServer(cb) {
	ensureServer({ env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } }, cb);
}

function showToolWindow(file, label, url) {
	const entry = lessonToolWindows.get(file);
	if (entry && !entry.win.isDestroyed()) {
		if (entry.url !== url) {
			entry.win.loadURL(url);
			entry.url = url;
		} else if (showsSimulator(entry.win)) {
			pushNoteColors(entry.win);
		}
		if (entry.win.isMinimized()) entry.win.restore();
		entry.win.show();
		entry.win.focus();
		return;
	}
	const win = new BrowserWindow({
		width: 1280,
		height: 860,
		title: label,
		icon: path.join(__dirname, "../shared/icon.ico"),
		autoHideMenuBar: true,
		webPreferences: {
			nodeIntegration: false,
			contextIsolation: true,
			preload: path.join(__dirname, "lesson-tools-preload.js"),
		},
	});
	win.setMenu(null);
	wireLessonToolNav(win, file);
	win.loadURL(url);
	win.on("closed", () => lessonToolWindows.delete(file));
	lessonToolWindows.set(file, { win, url });
}

function openLessonTool(tool) {
	const url = lessonToolUrl(tool);
	ensureLessonToolsServer(() => showToolWindow(tool.file, tool.label, url));
}

const _VIS_HTML = path.join(__dirname, "../../lesson_tools/simulator.html");

function openSimulatorWindow(logFilePath) {
	const stamp = Date.now();
	let payload = null;
	if (logFilePath) {
		let lessonFile = null;
		try {
			lessonFile =
				JSON.parse(fs.readFileSync(logFilePath, "utf8")).lessonFile || null;
		} catch (_) {}
		const scriptPath = path.join(
			__dirname,
			"../../lesson_tools/lv_expand_cli.py",
		);
		const py = resolvePython();
		const result = spawnSync(py, [scriptPath, logFilePath], {
			encoding: "utf8",
		});
		if (result.error) {
			payload = {
				micro: null,
				error: `Could not run Python (${py}): ${result.error.message}`,
			};
		} else if (result.status === 0) {
			try {
				const micro = JSON.parse(result.stdout);
				payload = { micro, lessonFile, error: null };
			} catch (e) {
				payload = {
					micro: null,
					error: `JSON parse error: ${e.message}`,
				};
			}
		} else {
			payload = {
				micro: null,
				error: result.stderr || `Python exited with code ${result.status}`,
			};
		}
		payload.loadedAt = stamp;
		if (lessonFile) {
			const imagesDir = path.join(path.dirname(lessonFile), "images");
			if (fs.existsSync(imagesDir))
				payload.imagesBase = folderUrl(imagesDir);
		}

		try {
			const resDir = path.resolve(
				path.dirname(logFilePath),
				"..",
				"resources",
			);
			if (fs.existsSync(resDir) && fs.statSync(resDir).isDirectory()) {
				payload.resourcesBase = pathToFileURL(resDir).href.replace(
					/\/?$/,
					"/",
				);
			}
		} catch (_) {}
	}

	let prevBounds = null;
	if (simulatorWindow && !simulatorWindow.isDestroyed()) {
		const old = simulatorWindow;
		simulatorWindow = null;
		try {
			prevBounds = old.getBounds();
		} catch (_) {}
		old.removeAllListeners("closed");
		old.destroy();
	}
	simulatorWindow = new BrowserWindow({
		width: prevBounds ? prevBounds.width : 1200,
		height: prevBounds ? prevBounds.height : 800,
		...(prevBounds ? { x: prevBounds.x, y: prevBounds.y } : {}),
		title: "Simulator",
		icon: path.join(__dirname, "../shared/icon.ico"),
		autoHideMenuBar: true,
		webPreferences: {
			nodeIntegration: false,
			contextIsolation: true,
		},
	});
	simulatorWindow.setMenu(null);
	enableDevToolsShortcut(simulatorWindow);
	simulatorWindow.webContents.setWindowOpenHandler(({ url }) => {
		if (/^https?:\/\//i.test(url)) shell.openExternal(url);
		return { action: "deny" };
	});
	const target = simulatorWindow;

	target.webContents.once("did-finish-load", () => {
		if (target.isDestroyed()) return;
		pushNoteColors(target);
		if (!payload) return;
		target.webContents
			.executeJavaScript(
				`window.__leoApplySimulatorData && window.__leoApplySimulatorData(${JSON.stringify(payload)});`,
			)
			.catch((e) => console.error("[LEO] simulator push failed:", e));
	});
	target.loadFile(_VIS_HTML);
	target.on("closed", () => {
		simulatorWindow = null;
	});
}

function closeToolWindows() {
	if (simulatorWindow && !simulatorWindow.isDestroyed()) {
		simulatorWindow.destroy();
	}
	for (const entry of [...lessonToolWindows.values()]) {
		if (entry.win && !entry.win.isDestroyed()) entry.win.destroy();
	}
}

module.exports = {
	LESSON_TOOLS,
	getCourseMenuState,
	setCourseMenuState,
	toolAvailability,
	cachedToolAvailability,
	refreshToolAvailability,
	hasRealLog,
	lessonWorkspaceFolder,
	openSimulator,
	openLessonTool,
	isLessonToolSender,
	openSimulatorWindow,
	launchVSCode,
	launchChrome,
	folderUrl,
	closeToolWindows,
	isDevToolsShortcut,
	setSettingsManager,
};
