const express = require("express");
const http = require("http");
const WebSocket = require("ws");
const os = require("os");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const QRCode = require("qrcode");
const EventEmitter = require("events");
const plugin = require("./plugin");
const InteractionView = require("../shared/interaction-view");
const REMOTE_MANIFEST = require("../shared/manifest.json");

const MAX_ID_LIST = 2000;
const MAX_POLL_OPTIONS = 8;

function remoteManifest(settings) {
	const forced = settings?.forcePortrait !== false;
	return { ...REMOTE_MANIFEST, orientation: forced ? "portrait" : "any" };
}

function shortText(v, max) {
	return typeof v === "string" ? v.slice(0, max) : "";
}

function pollOptions(v) {
	if (!Array.isArray(v)) return [];
	return v.slice(0, MAX_POLL_OPTIONS).map((o) => ({
		label: shortText(o && o.label, 20),
		text: shortText(o && o.text, 200),
	}));
}

function pollAnswers(v, optionCount) {
	if (!Array.isArray(v)) return [];
	const answers = new Map();
	for (const pair of v.slice(0, MAX_ID_LIST)) {
		if (!Array.isArray(pair)) continue;
		const [id, idx] = pair;
		if (
			InteractionView.isStudentId(id) &&
			Number.isInteger(idx) &&
			idx >= 0 &&
			idx < optionCount
		)
			answers.set(id, idx);
	}
	return [...answers].sort((a, b) => a[0] - b[0]);
}

function clampNum(v, max) {
	const n = Number(v);
	if (!Number.isFinite(n)) return 0;
	return Math.max(-max, Math.min(max, n));
}

function idList(v) {
	return InteractionView.idsWhere(
		Array.isArray(v) ? v.slice(0, MAX_ID_LIST) : v,
		InteractionView.isStudentId,
	);
}

const EDIT_KEYS = ["copy", "cut", "paste", "undo", "enter", "save"];

function clampScale(v) {
	const n = Number(v);
	if (!Number.isFinite(n) || n <= 0) return 1;
	return Math.max(0.1, Math.min(10, n));
}

const BARE_CLIENT_MESSAGES = [
	"toggle-active",
	"step-backward",
	"step-forward",
	"go-to-confirmed",
	"snippet-confirmed",
	"snippet-paste",
	"go-to-type-name",
	"note-confirmed",
	"media-confirmed",
	"media-dismissed",
	"unpin-windows",
	"interaction-overlay-shown",
	"interaction-overlay-closed",
	"mouse-drag-start",
	"mouse-drag-end",
	"timer-start",
	"timer-stop",
	"remote-key-press",
	"dismiss-question",
	"question-randomize",
	"show-attendance",
	"hide-attendance",
];

const FORWARDED_CLIENT_FIELDS = {
	"student-answered": ["studentName"],
	"show-student-interaction": [
		"interactionType",
		"studentName",
		"questionText?",
		"openedAt?",
	],
	"close-student-interaction": [
		"interactionType",
		"studentName",
		"questionText?",
		"openedAt?",
		"closedAt?",
		"answeredBy",
	],
};

const CLIENT_MESSAGE_SANITIZERS = {
	"jump-to": (d) => [Math.max(0, Math.round(clampNum(d.stepIndex, 1e7)))],
	"show-question": (d) => [!d || d.animate !== false],
	"mouse-move": (d) => [clampNum(d.dx, 5000), clampNum(d.dy, 5000)],
	"mouse-click": (d) => [d.button === "right" ? "right" : "left"],
	"mouse-scroll": (d) => [clampNum(d.dy, 5000)],
	"window-drag": (d) => [clampNum(d.dx, 10000), clampNum(d.dy, 10000)],
	"window-pinch": (d) => [
		clampScale(d.scale),
		clampNum(d.dx, 10000),
		clampNum(d.dy, 10000),
	],
	"timer-adjust": (d) => [clampNum(d.minutes, 600)],
	"pin-window": (d) => [d.pinned === true],
	"set-auto-pilot": (d) => [!!d && d.autoPilot === true],
	"remote-edit-key": (d) => [
		EDIT_KEYS.includes(d && d.action) ? d.action : "copy",
	],
	"set-present": (d) => [d.ids === null ? null : idList(d.ids)],
	"poll-round": (d) => [
		Number.isInteger(d.index) && d.index >= 0 && d.index < MAX_POLL_OPTIONS
			? d.index
			: null,
	],
	"poll-result": (d) => {
		const options = pollOptions(d.options);
		return [
			shortText(d.question, 500),
			options,
			pollAnswers(d.answers, options.length),
		];
	},
	"poll-closed": (d) => [!!d && d.correct === true],
};

const CLIENT_MESSAGE_TYPES = new Set([
	...BARE_CLIENT_MESSAGES,
	...Object.keys(FORWARDED_CLIENT_FIELDS),
	...Object.keys(CLIENT_MESSAGE_SANITIZERS),
]);

function clientMessageArgs(type, data) {
	const sanitize = CLIENT_MESSAGE_SANITIZERS[type];
	if (sanitize) return sanitize(data);
	const fields = FORWARDED_CLIENT_FIELDS[type];
	if (!fields) return [];
	return fields.map((f) =>
		f.endsWith("?") ? data[f.slice(0, -1)] || null : data[f],
	);
}

class LEOBroadcastServer extends EventEmitter {
	constructor(port = 8080) {
		super();
		this.port = port;
		this._clientSeq = 0;
		this.currentClientId = null;
		this.token = this._loadOrCreateDailyToken();
		this.app = express();
		this.server = null;
		this.wss = null;
		this.listening = false;
		this.currentState = {
			progress: 0,
			isActive: false,
			autoPilot: false,
			totalSteps: 0,
			currentStep: 0,
			lessonData: null,
			settings: null,
			activeQuestion: null,
			activeQuestionBgColor: null,
			activeQuestionOptions: [],
			activeQuestionShown: false,
			students: [],
			present: null,
			timeRemaining: null,
			activeGoTo: null,
			activeSnippet: null,
			activeNote: null,
			activeMedia: null,
			pinnedWindows: { image: false, web: false },
			floatingWindowCount: 0,
		};
	}

	_tokenPath() {
		return path.join(os.homedir(), ".leo-remote-token.json");
	}

	_localDateStr(d = new Date()) {
		const pad = (n) => String(n).padStart(2, "0");
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
	}

	_loadOrCreateDailyToken() {
		const today = this._localDateStr();
		try {
			const data = JSON.parse(fs.readFileSync(this._tokenPath(), "utf8"));
			if (
				data &&
				data.date === today &&
				typeof data.token === "string" &&
				data.token
			) {
				return data.token;
			}
		} catch (e) {}
		const token = crypto.randomBytes(16).toString("hex");
		try {
			fs.writeFileSync(
				this._tokenPath(),
				JSON.stringify({ date: today, token }),
				"utf8",
			);
		} catch (e) {}
		return token;
	}

	async start() {
		this.app.get("/", (req, res) => {
			res.sendFile(path.join(__dirname, "../remote.html"));
		});
		this.app.get("/manifest.json", (req, res) => {
			res.set("Cache-Control", "no-cache");
			res.type("application/manifest+json");
			res.send(JSON.stringify(remoteManifest(this.currentState.settings)));
		});
		this.app.use(express.static(__dirname + "/../shared/"));

		const custom = plugin.createServer
			? await plugin.createServer(this.app)
			: null;
		if (custom) {
			this.server = custom.server;
			this.protocol = custom.protocol || "https";
		} else {
			this.server = http.createServer(this.app);
			this.protocol = "http";
		}

		this.wss = new WebSocket.Server({
			server: this.server,
			verifyClient: (info) => this._verifyClient(info),
		});
		this.wss.on("error", (err) => {
			console.error(`[LEO] socket error: ${err.message}`);
		});
		this.wss.on("connection", (ws) => {
			console.log(`Client connected: ${ws._socket.remoteAddress}`);
			ws._leoId = ++this._clientSeq;
			ws.send(JSON.stringify({ type: "state", data: this.currentState }));
			this.emit("client-connected", ws._leoId);
			ws.on("message", (message) => {
				try {
					const data = JSON.parse(message);
					this.handleClientMessage(data, ws._leoId);
				} catch (err) {
					console.error("[LEO] bad client message:", err);
				}
			});
			ws.on("close", () => {
				this.emit("client-disconnected", ws._leoId);
			});
		});

		await this._listen();
	}

	_listen() {
		const MAX_PORT_ATTEMPTS = 10;
		let attempts = 0;
		return new Promise((resolve) => {
			const onError = (err) => {
				if (err.code === "EADDRINUSE" && ++attempts < MAX_PORT_ATTEMPTS) {
					console.log(`[LEO] port ${this.port} in use, trying next`);
					this.port++;
					this.server.listen(this.port);
					return;
				}
				this.server.removeListener("error", onError);
				this.server.removeListener("listening", onListening);
				this.listening = false;
				console.error(`[LEO] remote disabled: ${err.message}`);
				resolve();
			};
			const onListening = () => {
				this.server.removeListener("error", onError);
				this.listening = true;
				console.log("LEO ready");
				this.printLocalIPs();
				resolve();
			};
			this.server.on("error", onError);
			this.server.once("listening", onListening);
			this.server.listen(this.port);
		});
	}

	_verifyClient(info) {
		try {
			const reqUrl = new URL(info.req.url, "http://localhost");
			if (reqUrl.searchParams.get("t") !== this.token) return false;
			const origin = info.origin || info.req.headers.origin;
			if (origin && new URL(origin).host !== info.req.headers.host) {
				return false;
			}
			return true;
		} catch (e) {
			return false;
		}
	}

	remoteUrl(address) {
		const proto = this.protocol || "http";
		return `${proto}://${address}:${this.port}/?t=${this.token}`;
	}

	localRemoteUrls() {
		return Object.values(os.networkInterfaces())
			.flat()
			.filter((iface) => iface.family === "IPv4" && !iface.internal)
			.map((iface) => this.remoteUrl(iface.address));
	}

	printLocalIPs() {
		for (const url of this.localRemoteUrls()) console.log(`Remote: ${url}`);
	}

	broadcast(data) {
		if (!this.wss) return;
		const message = JSON.stringify(data);
		this.wss.clients.forEach((client) => {
			if (client.readyState === WebSocket.OPEN) client.send(message);
		});
	}

	updateLessonData(lessonData) {
		this.currentState.lessonData = lessonData;
		this.broadcast({ type: "lesson-data", data: lessonData });
	}

	updateCursor(currentStep) {
		this.currentState.currentStep = currentStep;
		this.broadcast({ type: "cursor", data: { currentStep } });
	}

	updateProgress(currentStep, totalSteps) {
		this.currentState.currentStep = currentStep;
		this.currentState.totalSteps = totalSteps;
		this.currentState.progress =
			totalSteps > 0 ? (currentStep / totalSteps) * 100 : 0;
		this.broadcast({
			type: "progress",
			data: {
				progress: this.currentState.progress,
				currentStep,
				totalSteps,
			},
		});
	}

	updateActiveState(isActive) {
		this.currentState.isActive = isActive;
		this.broadcast({ type: "active", data: { isActive } });
	}

	updateAutoPilot(autoPilot) {
		this.currentState.autoPilot = autoPilot;
		this.broadcast({ type: "auto-pilot", data: { autoPilot } });
	}

	clientCount() {
		if (!this.wss) return 0;
		let count = 0;
		this.wss.clients.forEach((client) => {
			if (client.readyState === WebSocket.OPEN) count++;
		});
		return count;
	}

	updateSettings(settings) {
		this.currentState.settings = settings;
		this.broadcast({ type: "settings", data: settings });
	}

	updateStudents(students) {
		const before = this.currentState.students;
		this.currentState.students = students || [];
		this.broadcast({
			type: "students",
			data: { students: this.currentState.students },
		});
		this._keepPresentFor(before);
	}

	_keepPresentFor(before) {
		const present = this.currentState.present;
		if (!present) return;
		const after = this.currentState.students;
		const kept = present.filter((id) => after[id - 1] === before[id - 1]);
		if (kept.length !== present.length) this.setPresent(kept);
	}

	setPresent(ids) {
		const present =
			ids == null
				? []
				: InteractionView.rosterIds(ids, this.currentState.students);
		this.currentState.present = present.length ? present : null;
		this.broadcast({
			type: "present",
			data: { present: this.currentState.present },
		});
		this.emit("present-changed", this.currentState.present);
	}

	addPresent(ids) {
		const present = this.currentState.present;
		if (!present) return;
		const missing = ids.filter((id) => !present.includes(id));
		if (missing.length) this.setPresent([...present, ...missing]);
	}

	broadcastQuestionStarted(question, students, bgColor, options) {
		this.currentState.activeQuestion = question;
		this.currentState.activeQuestionBgColor = bgColor || null;
		this.currentState.activeQuestionOptions = options || [];
		this.currentState.activeQuestionShown = false;
		if (students && students.length) {
			const before = this.currentState.students;
			this.currentState.students = students;
			this._keepPresentFor(before);
		}
		this.broadcast({
			type: "question-started",
			data: {
				question,
				students: this.currentState.students,
				bgColor,
				options: options || [],
			},
		});
	}

	broadcastQuestionShown() {
		this.currentState.activeQuestionShown = true;
		this.broadcast({ type: "question-shown", data: {} });
	}

	broadcastQuestionEnded() {
		this.currentState.activeQuestion = null;
		this.currentState.activeQuestionBgColor = null;
		this.currentState.activeQuestionOptions = [];
		this.currentState.activeQuestionShown = false;
		this.broadcast({ type: "question-ended", data: {} });
	}

	broadcastGoToStarted(payload) {
		this.currentState.activeGoTo = payload;
		this.broadcast({ type: "go-to-started", data: payload });
	}

	broadcastGoToTyping(data) {
		this.broadcast({ type: "go-to-typing", data });
	}

	broadcastGoToEnded() {
		this.currentState.activeGoTo = null;
		this.broadcast({ type: "go-to-ended", data: {} });
	}

	broadcastSnippetStarted(payload) {
		this.currentState.activeSnippet = payload;
		this.broadcast({ type: "snippet-started", data: payload });
	}

	broadcastSnippetEnded() {
		this.currentState.activeSnippet = null;
		this.broadcast({ type: "snippet-ended", data: {} });
	}

	broadcastNoteStarted(payload) {
		this.currentState.activeNote = payload;
		this.broadcast({ type: "note-started", data: payload });
	}

	broadcastNoteEnded() {
		this.currentState.activeNote = null;
		this.broadcast({ type: "note-ended", data: {} });
	}

	broadcastMediaStarted(payload) {
		this.currentState.activeMedia = payload;
		this.broadcast({ type: "media-started", data: payload });
	}

	broadcastMediaEnded() {
		this.currentState.activeMedia = null;
		this.broadcast({ type: "media-ended", data: {} });
	}

	updatePinnedWindows(pinned) {
		this.currentState.pinnedWindows = {
			image: !!pinned.image,
			web: !!pinned.web,
		};
		this.broadcast({
			type: "pinned-windows",
			data: this.currentState.pinnedWindows,
		});
	}

	updateTimer(timeRemaining) {
		this.currentState.timeRemaining = timeRemaining;
		this.broadcast({ type: "timer-tick", data: { timeRemaining } });
	}

	clearTimer() {
		this.currentState.timeRemaining = null;
		this.broadcast({ type: "timer-stopped", data: {} });
	}

	broadcastFloatingWindowOpened() {
		this.currentState.floatingWindowCount =
			(this.currentState.floatingWindowCount || 0) + 1;
		this.broadcast({ type: "floating-window-opened", data: {} });
	}

	broadcastFloatingWindowReshown() {
		this.broadcast({ type: "floating-window-opened", data: {} });
	}

	broadcastFloatingWindowClosed() {
		this.currentState.floatingWindowCount = Math.max(
			0,
			(this.currentState.floatingWindowCount || 0) - 1,
		);
		if (this.currentState.floatingWindowCount === 0) {
			this.broadcast({ type: "floating-window-closed", data: {} });
		}
	}

	handleClientMessage(message, clientId = null) {
		const { type, data } = message;
		this.currentClientId = clientId;
		try {
			if (CLIENT_MESSAGE_TYPES.has(type)) {
				this.emit("client-" + type, ...clientMessageArgs(type, data || {}));
			} else if (plugin.onClientMessage) {
				plugin.onClientMessage(type, data, this);
			}
		} finally {
			this.currentClientId = null;
		}
	}

	async getServerInfo() {
		if (!this.listening) return [];
		const serverInfos = [];
		for (const url of this.localRemoteUrls()) {
			try {
				const qrCodeDataUrl = await QRCode.toDataURL(url, {
					width: 300,
					margin: 2,
					color: { dark: "#000000", light: "#ffffff" },
				});
				serverInfos.push({ url, qrCodeDataUrl });
			} catch (err) {
				console.error("[LEO] QR failed:", err);
			}
		}
		return serverInfos;
	}
}

module.exports = LEOBroadcastServer;
module.exports.CLIENT_MESSAGE_TYPES = CLIENT_MESSAGE_TYPES;
module.exports.EDIT_KEYS = EDIT_KEYS;
module.exports.clampNum = clampNum;
module.exports.idList = idList;
