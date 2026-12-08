const {
	app,
	BrowserWindow,
	ipcMain,
	dialog,
	Menu,
	Tray,
	nativeImage,
	screen,
	shell,
} = require("electron");

const path = require("path");
const fs = require("fs");
const { WINDOW_CONFIG } = require("../shared/constants");
const {
	interactionBgColor,
	isTeacher,
	celebratesAnswer,
	isQuestion: isQuestionType,
	presentIndexes,
	pollCounts,
} = require("../shared/interaction-view");
const { parseQuestionOptions } = require("../shared/question-options");
const state = require("./state");

const {
	settingsManager,
	broadcastServer,
	hotkeyManager,
	keyboardHandler,
	resolveStudentName,
} = require("./context");
const { createApplicationMenu } = require("./app-menu");
const {
	MEDIA_FLOATS,
	FLOATING_WINDOW_MIN_WIDTH,
	FLOATING_WINDOW_MIN_HEIGHT,
	floatState,
	openQuestionWindow,
	openAttendanceList,
	updateAttendanceList,
	closeAttendanceList,
	closeAllChildWindows,
	unpinWindows,
	setQuestionWindowSquare,
	stopFloatLerp,
	_questionFloat,
	_imageFloat,
	_webFloat,
	_randomizerFloat,
	_attendanceFloat,
} = require("./floating-window-manager");
const {
	openSimulatorWindow,
	setCourseMenuState,
	refreshToolAvailability,
	isLessonToolSender,
	setSettingsManager,
} = require("./lesson-tools");
const { registerToolExport } = require("./tool-export");
const { releaseHeldMouseButton } = require("./remote-input");
const {
	popupSettings,
	enterPopup,
	endPopup,
	confirmPopup,
	confirmMedia,
	dismissMedia,
	armPopupKeys,
	pasteAndConfirm,
	armGoToName,
	typeNameOnKey,
	hasPendingName,
	stepGoToName,
	setNameProgressHandler,
	openPopupType,
	releaseCodeFromClipboard,
} = require("./popups");
const {
	showQuestion,
	beginQuestion,
	armQuestionShow,
	rearmQuestionShow,
	endQuestion,
} = require("./question-show");
const { popupsShown, popupsPause } = require("../shared/settings-schema");
const { createAutoPilot } = require("./auto-pilot");

const MainProcessTimer = require("./main-timer");

const mainPlugin = require("./plugin");
if (mainPlugin.registerMain) {
	mainPlugin.registerMain({ ipcMain, broadcastServer });
}

let tray = null;

// broadcast handlers

broadcastServer.on("client-toggle-active", () => {
	state.send("hotkey-toggle-active");
});
broadcastServer.on("client-step-backward", () => hotkeyManager.step(-1));
broadcastServer.on("client-step-forward", () => hotkeyManager.step(1));
broadcastServer.on("client-jump-to", (stepIndex) => {
	state.send("client-jump-to", stepIndex);
});
let randomizerPool = [];
broadcastServer.on("client-question-randomize", () => {
	if (!_questionFloat.isAlive()) return;
	const { students = [], present } = broadcastServer.currentState;
	randomizerPool = presentIndexes(students, present);
	if (!randomizerPool.length) return;
	const names = randomizerPool.map((idx) => students[idx]);
	const style = settingsManager.get("randomizerStyle") || "shuffle";
	_randomizerFloat.showOrReuse(
		{ names, style, bgColor: floatState.questionWindowBgColor },
		{},
	);
});
function presentNames() {
	const { students = [], present } = broadcastServer.currentState;
	if (!present) return [];
	return presentIndexes(students, present).map((idx) => students[idx]);
}
broadcastServer.on("client-set-present", (ids) => {
	broadcastServer.setPresent(ids);
});
broadcastServer.on("client-show-attendance", () =>
	openAttendanceList(presentNames()),
);
broadcastServer.on("client-hide-attendance", () => closeAttendanceList());
broadcastServer.on("present-changed", (present) => {
	state.send("present-changed", present);
	updateAttendanceList(presentNames());
});
broadcastServer.on("client-poll-round", (index) => {
	_questionFloat.send("set-poll-round", index);
});
broadcastServer.on("client-poll-result", (question, options, answers) => {
	if (options.length < 2) return;
	const { students = [] } = broadcastServer.currentState;
	const known = answers.filter(([id]) => students[id - 1] != null);
	_questionFloat.send("set-poll", pollCounts(options.length, known));
	broadcastServer.addPresent(known.map(([id]) => id));
	const result = { question, options, answers: known };
	if (_questionFloat.isAlive()) floatState.poll = result;
	else state.send("poll-result", result);
});
broadcastServer.on("client-poll-closed", (correct) => {
	if (!_questionFloat.isAlive()) return;
	if (floatState.poll) floatState.poll.correct = correct;
	if (floatState.questionWindowIsLesson) endQuestion();
	if (!correct) {
		_questionFloat.close({ force: true });
		return;
	}
	floatState.celebrating = true;
	state.send("poll-correct");
	afterRandomizer(() => _questionFloat.send("set-correct"));
});
const ANSWER_FADE_MS = 300;
function afterRandomizer(reveal) {
	if (_randomizerFloat.fadeOutAndClose(ANSWER_FADE_MS)) {
		setTimeout(() => {
			if (_questionFloat.isAlive()) reveal();
		}, ANSWER_FADE_MS);
	} else {
		reveal();
	}
}
function revealAnswer(studentName, onReveal) {
	const resolved = resolveStudentName(studentName);
	const celebrate = celebratesAnswer(studentName);
	floatState.questionWindowStudentAnswered = resolved;
	afterRandomizer(() => {
		if (onReveal) onReveal();
		_questionFloat.send("set-answered", resolved, celebrate);
	});
}
broadcastServer.on("client-student-answered", (studentName) => {
	endQuestion();
	revealAnswer(studentName, () =>
		state.send("question-answered", { studentName }),
	);
});
broadcastServer.on(
	"client-show-student-interaction",
	(interactionType, studentName, questionText, openedAt) => {
		endInteractionForms();
		const isQuestion = isQuestionType(interactionType);
		const teacherAsked = isQuestion && isTeacher(studentName);
		const resolved = teacherAsked ? null : resolveStudentName(studentName);
		const { text, options } = parseQuestionOptions(questionText);
		const displayText = isQuestion ? text || "(no question text)" : `Helping`;
		const emoji = isQuestion ? "❓" : "🤝";
		const bgColor = teacherAsked
			? settingsManager.get("colors.questionColor")
			: interactionBgColor(interactionType);
		openQuestionWindow(
			displayText,
			bgColor,
			{ emoji, asker: resolved },
			isQuestion ? options : [],
		);
	},
);
broadcastServer.on(
	"client-close-student-interaction",
	(
		interactionType,
		studentName,
		questionText,
		openedAt,
		closedAt,
		answeredBy,
	) => {
		floatState.questionWindowIsLesson = false;
		const answered = answeredBy !== undefined && answeredBy !== null;
		if (answered && _questionFloat.isAlive()) revealAnswer(answeredBy);
		else if (!floatState.celebrating) _questionFloat.close({ force: true });
		broadcastServer.broadcastQuestionEnded();
		state.send("log-student-interaction", {
			interactionType,
			studentName,
			questionText,
			openedAt,
			closedAt,
			answeredBy: answered ? answeredBy : null,
		});
	},
);
broadcastServer.on("client-show-question", (animate) => showQuestion(animate));
broadcastServer.on("client-go-to-confirmed", () => confirmPopup("go-to"));
broadcastServer.on("client-snippet-confirmed", () => confirmPopup("snippet"));
broadcastServer.on("client-note-confirmed", () => confirmPopup("note"));
broadcastServer.on("client-media-confirmed", () => confirmMedia());
broadcastServer.on("client-pin-window", (pinned) => {
	const float = MEDIA_FLOATS[openPopupType()];
	if (float && float.isAlive()) float.setPinned(pinned);
});
broadcastServer.on("client-media-dismissed", () => dismissMedia(MEDIA_FLOATS));
broadcastServer.on("client-unpin-windows", () => unpinWindows());
const autoPilot = createAutoPilot({ state, broadcastServer });
broadcastServer.on("client-set-auto-pilot", (on) => autoPilot.set(on));
const syncRemoteHotkeys = () =>
	hotkeyManager.setRemoteConnected(broadcastServer.clientCount() > 0);
broadcastServer.on("client-connected", () => {
	autoPilot.onClientConnected();
	syncRemoteHotkeys();
});
broadcastServer.on("client-disconnected", (clientId) => {
	releaseInteractionHold(clientId);
	autoPilot.onClientDisconnected();
	syncRemoteHotkeys();
});
broadcastServer.on("client-snippet-paste", () => pasteAndConfirm());
broadcastServer.on("client-go-to-type-name", () => armGoToName());
state.onPopupKey = () => {
	if (!hasPendingName()) return false;
	typeNameOnKey();
	return true;
};
state.onStepKey = (delta) => stepGoToName(delta);
setNameProgressHandler((p) => {
	broadcastServer.broadcastGoToTyping(p);
	state.send("go-to-typing", p);
});
broadcastServer.on("client-dismiss-question", () => {
	endQuestion();
	if (floatState.questionWindowIsLesson) {
		_questionFloat.close({ force: true });
	}
});
const interactionHolds = new Map();
const interactionForms = new Set();
const DESK_CLIENT = null;

function syncInteractionKey() {
	hotkeyManager.setConfirmOverride(
		interactionForms.size ? showInteractionByKey : null,
	);
}

function showInteractionByKey() {
	if (interactionForms.has(DESK_CLIENT)) state.send("interaction-show");
	else broadcastServer.broadcast({ type: "interaction-show", data: {} });
}

function endInteractionForm(clientId) {
	if (interactionForms.delete(clientId)) syncInteractionKey();
}

function endInteractionForms() {
	if (!interactionForms.size) return;
	interactionForms.clear();
	syncInteractionKey();
}

function releaseInteractionHold(clientId) {
	endInteractionForm(clientId);
	const release = interactionHolds.get(clientId);
	if (!release) return;
	interactionHolds.delete(clientId);
	release();
}

broadcastServer.on("client-interaction-overlay-shown", () => {
	const clientId = broadcastServer.currentClientId;
	interactionForms.add(clientId);
	syncInteractionKey();
	if (interactionHolds.has(clientId)) return;
	interactionHolds.set(clientId, state.pause(`interaction:${clientId}`));
	state.send("stop-auto-run");
});
broadcastServer.on("client-interaction-overlay-closed", () => {
	releaseInteractionHold(broadcastServer.currentClientId);
});

const timer = new MainProcessTimer();

timer.on("tick", (remaining) => {
	broadcastServer.updateTimer(remaining);
});
timer.on("stopped", () => {
	broadcastServer.clearTimer();
});

broadcastServer.on("client-timer-start", () => {
	timer.start();
});
broadcastServer.on("client-timer-stop", () => {
	timer.stop();
});
broadcastServer.on("client-timer-adjust", (minutes) => {
	timer.adjust(minutes);
});

// IPC handlers

state.onToggleWindow = toggleMainWindow;
state.onShowAbout = () => showEditorTip(true);

let toolsMenuSync = null;
function syncToolsMenu() {
	if (toolsMenuSync) return toolsMenuSync;
	toolsMenuSync = refreshToolAvailability()
		.then((changed) => {
			if (changed) createApplicationMenu();
		})
		.catch((err) => {
			console.error("[LEO] tools menu refresh failed:", err);
		})
		.finally(() => {
			toolsMenuSync = null;
		});
	return toolsMenuSync;
}

ipcMain.on("set-course-menu", (event, payload) => {
	setCourseMenuState(payload);
	createApplicationMenu();
	syncToolsMenu();
});

ipcMain.on("update-students", (event, students) => {
	broadcastServer.updateStudents(students);
});

ipcMain.on("open-qr-cards", (event, file) => {
	if (typeof file === "string" && path.basename(file) === "qr-cards.html")
		shell.openPath(file);
});

ipcMain.on(
	"enter-question-block",
	(event, { question, options, students, bgColor }) => {
		const popup = popupSettings();
		beginQuestion(popupsPause(popup));
		if (popupsShown(popup)) {
			broadcastServer.broadcastQuestionStarted(
				question,
				students,
				bgColor,
				options,
			);
		} else {
			broadcastServer.broadcastQuestionEnded();
		}
		openQuestionWindow(question, bgColor, null, options);
		armQuestionShow();
	},
);

ipcMain.on("randomizer-done", (event, pick) => {
	const index = randomizerPool[pick];
	const name = (broadcastServer.currentState.students || [])[index];
	if (name != null) {
		broadcastServer.broadcast({
			type: "randomizer-result",
			data: { index, name },
		});
	}
});

const FLOAT_WINDOWS = [
	{ name: "question", float: _questionFloat },
	{ name: "randomizer", float: _randomizerFloat, close: "force" },
	{
		name: "attendance",
		float: _attendanceFloat,
		close: "force",
		ended: "attendance-closed",
	},
	{
		name: "image",
		float: _imageFloat,
		close: "soft",
		forceClose: true,
		pin: true,
		popup: true,
	},
	{
		name: "web",
		float: _webFloat,
		close: "soft",
		forceClose: true,
		pin: true,
		popup: true,
	},
];

for (const w of FLOAT_WINDOWS) {
	ipcMain.on(`open-${w.name}-devtools`, () => {
		const win = w.float.activeWin;
		if (win) win.webContents.openDevTools({ mode: "detach" });
	});
	if (w.close) {
		ipcMain.on(`close-${w.name}-window`, () => {
			w.float.close(w.close === "force" ? { force: true } : undefined);
			if (w.popup) endPopup(w.name);
			if (w.ended) broadcastServer.broadcast({ type: w.ended, data: {} });
		});
	}
	if (w.forceClose) {
		ipcMain.on(`force-close-${w.name}-window`, () =>
			w.float.close({ force: true }),
		);
	}
	if (w.pin) {
		ipcMain.on(`pin-${w.name}-window`, (event, pinned) =>
			w.float.setPinned(pinned),
		);
	}
}

ipcMain.on("question-window-shape", (event, shape) => {
	if (shape === "circle") setQuestionWindowSquare();
});

ipcMain.on("close-question-window", () => {
	endQuestion();
	_questionFloat.close({ force: true });
	broadcastServer.broadcastQuestionEnded();
});

ipcMain.on("enter-go-to-block", (event, payload) =>
	enterPopup("go-to", payload),
);
ipcMain.on("close-go-to-popup", () => endPopup("go-to"));

ipcMain.on("enter-snippet-block", (event, payload) =>
	enterPopup("snippet", payload),
);
ipcMain.on("close-snippet-popup", () => endPopup("snippet"));

ipcMain.on("enter-note-block", (event, payload) => enterPopup("note", payload));
ipcMain.on("close-note-popup", () => endPopup("note"));

ipcMain.on("enter-image-block", (event, payload) =>
	enterPopup("image", payload),
);
ipcMain.on("enter-web-block", (event, payload) => enterPopup("web", payload));

ipcMain.on("start-interaction", (event, interactionType) => {
	broadcastServer.broadcast({
		type: "open-interaction",
		data: { interactionType },
	});
});

const DESK_ACTIONS = new Set([
	"client-go-to-confirmed",
	"client-snippet-confirmed",
	"client-go-to-type-name",
	"client-note-confirmed",
	"client-media-confirmed",
	"client-show-question",
	"client-student-answered",
	"client-dismiss-question",
	"client-question-randomize",
	"client-interaction-overlay-shown",
	"client-interaction-overlay-closed",
	"client-show-student-interaction",
	"client-close-student-interaction",
]);

ipcMain.on("desk-action", (event, payload) => {
	const type = payload && payload.type;
	if (!DESK_ACTIONS.has(type)) return;
	const args = Array.isArray(payload.args) ? payload.args : [];
	broadcastServer.emit(type, ...args);
});

ipcMain.on(
	"open-image-window",
	(event, { imageName, lessonFilePath, shouldPin }) => {
		if (!lessonFilePath) return;
		const imagePath = path.join(
			path.dirname(lessonFilePath),
			"images",
			imageName,
		);
		if (!fs.existsSync(imagePath)) {
			console.log(`[LEO] image not found: ${imagePath}`);
			return;
		}
		_imageFloat.showOrReuse(
			{ imagePath, shouldPin },
			{ shouldPin, gatePin: true },
		);
	},
);

const IMAGE_WINDOW_DISPLAY_SCALE = 0.95;

ipcMain.on("resize-image-window", (event, { width, height }) => {
	const win = _imageFloat.activeWin;
	if (!win) return;
	const display = screen.getPrimaryDisplay();
	const maxW = Math.floor(
		display.workAreaSize.width * IMAGE_WINDOW_DISPLAY_SCALE,
	);
	const maxH = Math.floor(
		display.workAreaSize.height * IMAGE_WINDOW_DISPLAY_SCALE,
	);
	const scale = Math.min(1, maxW / width, maxH / height);
	const newW = Math.round(width * scale);
	const newH = Math.round(height * scale);
	win.setSize(newW, newH);
	win.center();
	const b = win.getBounds();
	_imageFloat.rect = { x: b.x, y: b.y, w: b.width, h: b.height };
});

ipcMain.on("open-web-window", (event, { url, shouldPin }) => {
	_webFloat.showOrReuse({ url, shouldPin }, { shouldPin, gatePin: true });
});

let activeResize = null;
function stopActiveResize() {
	if (!activeResize) return;
	clearInterval(activeResize.interval);
	ipcMain.removeListener("end-resizing", activeResize.stopResize);
	activeResize = null;
}

ipcMain.on("start-resizing", (event, edge) => {
	stopFloatLerp();
	stopActiveResize();
	const win = event.sender.getOwnerBrowserWindow();
	if (!win) return;
	const initBounds = win.getBounds();
	const initCursor = screen.getCursorScreenPoint();
	const stopResize = () => stopActiveResize();
	ipcMain.once("end-resizing", stopResize);
	const interval = setInterval(() => {
		if (!win || win.isDestroyed()) {
			stopActiveResize();
			return;
		}
		const cur = screen.getCursorScreenPoint();
		const dx = cur.x - initCursor.x;
		const dy = cur.y - initCursor.y;
		const b = { ...initBounds };
		if (edge === "move") {
			b.x = initBounds.x + dx;
			b.y = initBounds.y + dy;
			win.setBounds(b);
			return;
		}
		if (edge.includes("right")) {
			b.width = Math.max(FLOATING_WINDOW_MIN_WIDTH, initBounds.width + dx);
		}
		if (edge.includes("bottom")) {
			b.height = Math.max(
				FLOATING_WINDOW_MIN_HEIGHT,
				initBounds.height + dy,
			);
		}
		if (edge.includes("left")) {
			b.x = initBounds.x + dx;
			b.width = Math.max(FLOATING_WINDOW_MIN_WIDTH, initBounds.width - dx);
		}
		if (edge.includes("top")) {
			b.y = initBounds.y + dy;
			b.height = Math.max(
				FLOATING_WINDOW_MIN_HEIGHT,
				initBounds.height - dy,
			);
		}
		win.setBounds(b);
	}, 16);
	activeResize = { interval, stopResize };
});

ipcMain.on("set-active", (event, isActive) => {
	state.isActive = isActive;
	broadcastServer.updateActiveState(isActive);
	if (isActive) {
		cleanupAutoRun();
		state.clearQueue();
		state.send("stop-auto-run");
		hotkeyManager.registerAutoTypingHotkeys();
		hotkeyManager.refreshLayoutKeys();
		armConfirmKey();
	} else {
		hotkeyManager.unregisterAutoTypingHotkeys();
		hotkeyManager.unregisterConfirmPopup();
	}
});
ipcMain.on("set-active", () => autoPilot.onActiveChanged());
ipcMain.on("type-character", (event, char) =>
	keyboardHandler.typeCharacter(char),
);
ipcMain.on("input-complete", () => keyboardHandler.processQueue());
ipcMain.on("auto-run-complete", () => cleanupAutoRun());
ipcMain.on(
	"start-auto-run-block",
	async (event, { steps, startIndex, speed }) => {
		await keyboardHandler.autoRunBlock(steps, startIndex, speed);
		cleanupAutoRun();
		state.send("auto-run-finished");
	},
);

const LESSON_FILTERS = [{ name: "LEO Lesson", extensions: ["leo", "json"] }];

ipcMain.handle("show-save-dialog", async (event, opts = {}) => {
	const result = await dialog.showSaveDialog(state.mainWindow, {
		filters: LESSON_FILTERS,
		defaultPath: opts.defaultPath || "lesson.leo",
		title: opts.title || undefined,
	});
	return result.filePath;
});
ipcMain.handle("show-open-dialog", async (event, opts = {}) => {
	const result = await dialog.showOpenDialog(state.mainWindow, {
		filters: LESSON_FILTERS,
		properties: ["openFile"],
		defaultPath: opts.defaultPath || undefined,
	});
	return result.filePaths[0];
});
ipcMain.handle("show-choice-dialog", async (event, opts = {}) => {
	const { response } = await dialog.showMessageBox(state.mainWindow, {
		type: opts.type || "question",
		title: opts.title || "LEO",
		message: opts.message || "",
		detail: opts.detail || undefined,
		buttons: opts.buttons || ["OK"],
		defaultId: opts.defaultId || 0,
		cancelId: opts.cancelId === undefined ? -1 : opts.cancelId,
		noLink: true,
	});
	return response;
});
ipcMain.handle("show-open-course-dialog", async () => {
	const result = await dialog.showOpenDialog(state.mainWindow, {
		title: "Open Course Folder",
		properties: ["openDirectory"],
	});
	return result.filePaths[0];
});
ipcMain.handle("show-create-course-dialog", async () => {
	const result = await dialog.showSaveDialog(state.mainWindow, {
		title: "New Course",
		buttonLabel: "Create Course",
		defaultPath: "MyCourse",
		properties: ["createDirectory"],
	});
	return result.filePath;
});
registerToolExport({
	ipcMain,
	dialog,
	shell,
	BrowserWindow,
	isToolSender: isLessonToolSender,
});
setSettingsManager(settingsManager);

ipcMain.on("update-plan-data", (e, d) => broadcastServer.updateLessonData(d));
ipcMain.on("update-cursor", (e, s) => broadcastServer.updateCursor(s));
ipcMain.on("update-progress", (e, d) =>
	broadcastServer.updateProgress(d.currentStep, d.totalSteps),
);
ipcMain.handle("get-settings", () => settingsManager.getAll());
ipcMain.handle("get-server-info", async () => broadcastServer.getServerInfo());

ipcMain.on("save-settings", (event, settings) => {
	Object.keys(settings).forEach((key) => {
		const incoming = settings[key];
		const isPlainObject =
			incoming !== null &&
			typeof incoming === "object" &&
			!Array.isArray(incoming);
		settingsManager.settings[key] = isPlainObject
			? { ...settingsManager.settings[key], ...incoming }
			: incoming;
	});
	settingsManager.save();
	reapplySettings();
	broadcastServer.updateSettings(settingsManager.getAll());
	createApplicationMenu();
	event.reply("settings-saved", settingsManager.getAll());
});
ipcMain.on("reset-settings", (event) => {
	settingsManager.reset();
	reapplySettings();
	broadcastServer.updateSettings(settingsManager.getAll());
	event.reply("settings-loaded", settingsManager.getAll());
});

ipcMain.on("open-simulator-window", (_event, logFilePath) => {
	openSimulatorWindow(logFilePath);
});

// window functions

function reapplySettings() {
	hotkeyManager.unregisterAll();
	hotkeyManager.registerSystemShortcuts();
	if (state.isActive) {
		hotkeyManager.registerAutoTypingHotkeys();
	}
	if (state.isAutoRunning) {
		hotkeyManager.registerEscapeForAutoRun();
	}
	armConfirmKey();
	keyboardHandler.updatePlatformSettings();
	hotkeyManager.refreshLayoutKeys();
}

function armConfirmKey() {
	if (!armPopupKeys()) rearmQuestionShow();
	syncInteractionKey();
}

function cleanup() {
	releaseHeldInput();
	hotkeyManager.unregisterAutoTypingHotkeys();
	state.reset();
}

function releaseHeldInput() {
	try {
		releaseCodeFromClipboard();
	} catch (err) {
		console.error("[LEO] clipboard release failed:", err);
	}
	try {
		releaseHeldMouseButton();
	} catch (err) {
		console.error("[LEO] mouse release failed:", err);
	}
}

function cleanupAutoRun() {
	state.stopAutoRun();
	state.unlock();
	hotkeyManager.unregisterEscape();
}

const EDITOR_SETTINGS_FILE = path.join(
	__dirname,
	"../../settings/vscode_settings.json",
);

const EDITOR_TIP =
	"Autocomplete, bracket closing and suggestion popups " +
	"may interfere with your plans. I recommend you switch to the settings provided in:\n" +
	"settings/vscode_settings.json before you get used to LEO (paste it into your VS Code settings.json)";

async function showEditorTip(about) {
	const canShow = fs.existsSync(EDITOR_SETTINGS_FILE);
	if (!canShow && !about) return;
	const { response } = await dialog.showMessageBox(state.mainWindow, {
		type: "info",
		title: about ? "About LEO" : "Recommended editor settings",
		message: about
			? `LEO ${app.getVersion()}`
			: "LEO types into your editor as if you were typing.",
		detail: about
			? `LEO types into your editor as if you were typing.\n\n${EDITOR_TIP}`
			: `${EDITOR_TIP}\n\nThis message is shown only once.`,
		buttons: canShow
			? ["Show me the settings", about ? "Close" : "Later"]
			: ["Close"],
		defaultId: 0,
		cancelId: canShow ? 1 : 0,
	});
	if (canShow && response === 0) shell.showItemInFolder(EDITOR_SETTINGS_FILE);
}

async function showEditorTipOnce() {
	if (settingsManager.get("editorTipSeen")) return;
	settingsManager.set("editorTipSeen", true);
	await showEditorTip(false);
}

async function createWindow() {
	const config = {
		...WINDOW_CONFIG,
		autoHideMenuBar: false,
		icon: path.join(__dirname, "../shared/icon.ico"),
	};
	state.mainWindow = new BrowserWindow(config);
	createApplicationMenu();
	state.mainWindow.loadFile(path.join(__dirname, "../index.html"));
	try {
		await broadcastServer.start();
	} catch (err) {
		console.error("[LEO] server failed to start:", err);
	}
	broadcastServer.updateSettings(settingsManager.getAll());
	hotkeyManager.registerSystemShortcuts();
	hotkeyManager.refreshLayoutKeys();
	state.mainWindow.webContents.on("did-finish-load", () => {
		state.send("settings-loaded", settingsManager.getAll());
		autoPilot.sync();
		showEditorTipOnce();
		if (pendingOpenFile) {
			_sendOpenPath(pendingOpenFile);
			pendingOpenFile = null;
		}
	});
	state.mainWindow.on("close", () => {
		app.isQuitting = true;
		if (tray) {
			tray.destroy();
			tray = null;
		}
		closeAllChildWindows();
	});
	state.mainWindow.on("focus", () => syncToolsMenu());
	state.mainWindow.on("closed", () => {
		state.mainWindow = null;
	});
	state.mainWindow.on("minimize", (event) => {
		event.preventDefault();
		state.mainWindow.hide();
	});
}

function createTray() {
	const trayIcon = nativeImage.createFromPath(
		path.join(__dirname, "../shared/icon.ico"),
	);
	tray = new Tray(trayIcon.resize({ width: 16, height: 16 }));
	tray.setToolTip("LEO");
	tray.on("click", () => toggleMainWindow());
	tray.setContextMenu(
		Menu.buildFromTemplate([
			{
				label: "Quit",
				click: () => {
					app.isQuitting = true;
					app.quit();
				},
			},
		]),
	);
}

function toggleMainWindow() {
	if (!state.mainWindow) return;
	if (!state.mainWindow.isVisible()) {
		state.mainWindow.show();
		state.mainWindow.focus();
	} else if (!state.mainWindow.isFocused()) {
		state.mainWindow.focus();
	} else {
		state.mainWindow.hide();
	}
}

const OPENABLE_FILE_RE = /\.(leo|json|leo-course)$/i;
const COURSE_FILE_RE = /\.leo-course$/i;

let pendingOpenFile = _extractLeoPath(process.argv);

function _extractLeoPath(argv) {
	for (const arg of argv.slice(1)) {
		if (typeof arg !== "string") continue;
		if (OPENABLE_FILE_RE.test(arg) && fs.existsSync(arg)) return arg;
	}
	return null;
}

function _sendOpenPath(filePath) {
	if (COURSE_FILE_RE.test(filePath)) {
		state.send("open-course-path", path.dirname(filePath));
	} else {
		state.send("open-plan-file", filePath);
	}
}

function _raiseMainWindow() {
	if (state.mainWindow.isMinimized()) state.mainWindow.restore();
	state.mainWindow.show();
	state.mainWindow.focus();
}

function _openPlanInWindow(filePath) {
	if (!filePath || !state.mainWindow) return;
	_raiseMainWindow();
	_sendOpenPath(filePath);
}

if (!app.requestSingleInstanceLock()) {
	app.quit();
} else {
	app.on("second-instance", (_event, argv) => {
		const filePath = _extractLeoPath(argv);
		if (filePath) {
			_openPlanInWindow(filePath);
		} else if (state.mainWindow) {
			_raiseMainWindow();
		}
	});
	app.on("open-file", (event, filePath) => {
		event.preventDefault();
		if (state.mainWindow) _openPlanInWindow(filePath);
		else pendingOpenFile = filePath;
	});
	app.whenReady().then(() => {
		createWindow().catch((err) => {
			console.error("[LEO] main window failed:", err);
		});
		createTray();
	});
}
app.on("window-all-closed", () => {
	app.quit();
});
app.on("activate", () => {
	if (state.mainWindow === null) createWindow();
});
app.on("before-quit", () => releaseHeldInput());
app.on("will-quit", () => {
	cleanup();
	if (tray) tray.destroy();
});
