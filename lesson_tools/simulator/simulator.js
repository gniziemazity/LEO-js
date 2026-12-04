"use strict";

const PAUSE_CAP_MS = 3000;

const MAIN_FILE = "MAIN";

function visibleFileTabs(files, activeFilename) {
	return Object.keys(files).filter((name) => {
		if (name !== MAIN_FILE) return true;
		if (name === activeFilename) return true;
		return (files[name].text || "").trim() !== "";
	});
}

const WEB_MAIN_EXT = new Set([
	".html",
	".htm",
	".css",
	".js",
	".ts",
	".tsx",
	".json",
]);

function mainExportName(ext) {
	const e = String(ext || ".html").toLowerCase();
	return (WEB_MAIN_EXT.has(e) ? "index" : "main") + e;
}

function exportFileEntries(files, mainName) {
	const entries = [];
	for (const [key, st] of Object.entries(files || {})) {
		const text = (st && st.text) || "";
		if (key === MAIN_FILE && !text) continue;
		const path = (key === MAIN_FILE ? mainName : key).replace(/\\/g, "/");
		const parts = path.split("/");
		if (
			!path ||
			path.startsWith("/") ||
			/^[a-z]:/i.test(path) ||
			parts.some((s) => s === "" || s === "." || s === "..")
		) {
			continue;
		}
		entries.push({ path, text });
	}
	entries.sort((a, b) => a.path.localeCompare(b.path));
	return entries;
}

function computeSkipRegions(cumDelay, cap) {
	const regions = [];
	if (!cumDelay) return regions;
	for (let i = 1; i < cumDelay.length; i++) {
		const gap = cumDelay[i] - cumDelay[i - 1];
		if (gap > cap) {
			regions.push({ start: cumDelay[i - 1] + cap, end: cumDelay[i] });
		}
	}
	return regions;
}

function previewFileKey(files) {
	const has = (k) => !!(files[k] && files[k].text);
	if (has("MAIN")) return "MAIN";
	const html = Object.keys(files).filter((k) => /\.html?$/i.test(k) && has(k));
	return html.find((k) => /(^|\/)index\.html?$/i.test(k)) || html[0] || "MAIN";
}

function pauseStepIn(micro, from, to) {
	for (let i = from; i < to; i++) {
		if (micro[i] && micro[i][0] === "note") return i;
	}
	return -1;
}

const GO_TO_NAMES = { MAIN: "Main Editor", DEV: "Dev Tools" };

function withLogNotes(events) {
	if (events.some((e) => e && e.note != null)) return events;
	const firstChar = events.findIndex((e) => e && e.char != null);
	const out = [];
	events.forEach((e, i) => {
		if (e.interaction === "teacher-question" && e.info)
			out.push({
				timestamp: e.timestamp,
				note: String(e.info),
				note_kind: "question",
			});
		if (
			e.move_to != null &&
			i > firstChar &&
			events[i - 1]?.move_to == null
		) {
			const targets = [];
			for (let j = i; events[j]?.move_to != null; j++)
				targets.push(
					GO_TO_NAMES[events[j].move_to] || String(events[j].move_to),
				);
			out.push({
				timestamp: e.timestamp,
				note: `Go to ${targets.join(" → ")}`,
				note_kind: "go-to",
			});
		}
		out.push(e);
	});
	return out;
}

const QUESTION_MATCH_MS = 2000;

const SIM_LOG_URL_PREFIXES = [
	"https://raw.githubusercontent.com/gniziemazity/LEO-js/main/",
];

function simLogUrlAllowed(url, origin) {
	if (url.origin === origin) return true;
	return SIM_LOG_URL_PREFIXES.some((p) => url.href.startsWith(p));
}

function mediaSrc(kind, name, imageUris, imagesBase) {
	if (kind === "web") return /^https?:\/\//i.test(name) ? name : "";
	if (imageUris[name]) return imageUris[name];
	return imagesBase ? imagesBase + encodeURIComponent(name) : "";
}

function noteSteps(micro) {
	const out = [];
	for (let i = 0; i < micro.length; i++)
		if (micro[i] && micro[i][0] === "note") out.push(i);
	return out;
}

function noteAt(micro, notes, idx, ends = null) {
	let lo = 0;
	let hi = notes.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (notes[mid] < idx) lo = mid + 1;
		else hi = mid;
	}
	if (!lo) return -1;
	const i = notes[lo - 1];
	if (i === idx - 1) return i;
	const kind = micro[i][4];
	if (kind === "go-to") return -1;
	if (kind === "question") {
		const end = ends ? ends.get(i) : undefined;
		if (end == null || (micro[idx - 1][2] || 0) > end) return -1;
	}
	return i;
}

function questionInteractions(micro, notes, interactions, want = () => true) {
	const asked = (interactions || []).filter(
		(it) => it.interaction === "teacher-question" && want(it),
	);
	const found = new Map();
	for (const i of notes) {
		if (micro[i][4] !== "question") continue;
		let best = null;
		for (const it of asked) {
			const d = Math.abs(it.timestamp - micro[i][2]);
			if (d <= QUESTION_MATCH_MS && (!best || d < best.d)) best = { d, it };
		}
		if (best) found.set(i, best.it);
	}
	return found;
}

function questionEnds(micro, notes, interactions) {
	const ends = new Map();
	for (const [i, it] of questionInteractions(
		micro,
		notes,
		interactions,
		(it) => it.closed_at != null,
	))
		ends.set(i, it.closed_at);
	return ends;
}

function answeredByText(answeredBy, lookup) {
	let ids;
	if (Array.isArray(answeredBy)) ids = answeredBy;
	else if (answeredBy == null || answeredBy === "") ids = [];
	else ids = String(answeredBy).split(",");
	const named = { 0: "Teacher", "-1": "Someone" };
	return ids
		.map((id) => named[String(id).trim()] || lookup(id))
		.filter(Boolean)
		.join(", ");
}

function noteDisplayText(text) {
	return String(text).replace(/⚓[^⚓\s]+⚓/g, "⚓");
}

function goToNoteParts(text) {
	const s = String(text);
	const at = s.indexOf(": ");
	if (at < 0) return { where: s, why: "" };
	return { where: s.slice(0, at), why: s.slice(at + 2) };
}

function tsDayTitle(ts) {
	const d = new Date(ts);
	const day = d.toLocaleDateString("en-GB", {
		weekday: "long",
		day: "numeric",
		month: "long",
		year: "numeric",
	});
	return `${day}, ${d.toLocaleTimeString("en-GB")}`;
}

function goToDestination(micro, i) {
	let file = null;
	let anchor = null;
	for (let j = i + 1; j < micro.length; j++) {
		const [kind, target] = micro[j];
		if (kind === "switch_file") file = target;
		else if (kind === "switch_editor") {
			if (target === "main") file = "MAIN";
		} else if (kind === "move_anchor") anchor = target;
		else break;
	}
	return anchor == null ? null : { file, anchor };
}

function goToTargetsDev(micro, i) {
	for (let j = i + 1; j < micro.length; j++) {
		const [kind, target] = micro[j];
		if (kind === "switch_editor") return target === "dev";
		if (kind !== "switch_file" && kind !== "move_anchor") break;
	}
	return false;
}

const CONSOLE_MAX_LINES = 500;

function leoConsoleHook(win, gen) {
	const post = (level, text) => {
		try {
			win.parent.postMessage({ leoConsole: gen, level, text }, "*");
		} catch (_) {}
	};
	const fmt = (v, depth, top) => {
		if (typeof v === "string") return top ? v : `'${v}'`;
		if (typeof v === "function") return `ƒ ${v.name || ""}()`;
		if (typeof v !== "object" || v === null) return String(v);
		const tag = Object.prototype.toString.call(v).slice(8, -1);
		if (tag === "Error") return `${v.name}: ${v.message}`;
		if (typeof v.nodeType === "number" && typeof v.nodeName === "string") {
			if (v.nodeType !== 1) return v.nodeName;
			return `<${v.nodeName.toLowerCase()}${v.id ? ` id="${v.id}"` : ""}>`;
		}
		if (Array.isArray(v)) {
			if (depth > 2) return `Array(${v.length})`;
			const items = v.slice(0, 100).map((x) => fmt(x, depth + 1, false));
			if (v.length > 100) items.push("…");
			return `${top ? `(${v.length}) ` : ""}[${items.join(", ")}]`;
		}
		if (depth > 2) return "{…}";
		const keys = Object.keys(v);
		const items = keys
			.slice(0, 50)
			.map((k) => `${k}: ${fmt(v[k], depth + 1, false)}`);
		if (keys.length > 50) items.push("…");
		return `${tag === "Object" ? "" : `${tag} `}{${items.join(", ")}}`;
	};
	const show = (v) => {
		try {
			return fmt(v, 0, true);
		} catch (_) {
			return "[object]";
		}
	};
	const c = win.console;
	const levels = {
		log: "log",
		info: "log",
		debug: "log",
		dir: "log",
		table: "log",
		warn: "warn",
		error: "error",
	};
	for (const [name, level] of Object.entries(levels)) {
		const orig = c[name];
		c[name] = function (...args) {
			post(level, args.map(show).join(" "));
			if (typeof orig === "function") return orig.apply(c, args);
		};
	}
	const origClear = c.clear;
	c.clear = function () {
		post("clear", "");
		if (typeof origClear === "function") return origClear.apply(c);
	};
	win.addEventListener("error", (e) => {
		const m = e && e.message ? String(e.message) : "Error";
		post("error", /^Uncaught\b/.test(m) ? m : `Uncaught ${m}`);
	});
	win.addEventListener("unhandledrejection", (e) => {
		post("error", `Uncaught (in promise) ${show(e && e.reason)}`);
	});
}

function withHeadScript(html, script) {
	const s = String(html || "");
	const tag = `<script>${script}</script>`;
	const after = (re) => s.replace(re, (m) => m + tag);
	if (/<head\b[^>]*>/i.test(s)) return after(/<head\b[^>]*>/i);
	if (/<html\b[^>]*>/i.test(s)) return after(/<html\b[^>]*>/i);
	if (/^\s*<!doctype\b[^>]*>/i.test(s)) return after(/^\s*<!doctype\b[^>]*>/i);
	return tag + s;
}

function consolePreviewSrcdoc(html, gen) {
	return withHeadScript(
		html,
		`(${leoConsoleHook.toString()})(window, ${gen});`,
	);
}

function addConsoleLine(lines, level, text) {
	if (level === "clear") return [];
	const last = lines[lines.length - 1];
	if (last && last.level === level && last.text === text) {
		last.count++;
		return lines;
	}
	lines.push({ level, text, count: 1 });
	if (lines.length > CONSOLE_MAX_LINES)
		lines.splice(0, lines.length - CONSOLE_MAX_LINES);
	return lines;
}

class Simulator {
	constructor() {
		this.micro = [];
		this.microIdx = 0;
		this.playing = false;
		this.speed = 8.0;
		this._silent = false;

		this._imageUris = {};
		this._interactions = [];
		this._studentNameMap = {};
		this.main = new TextState();
		this.dev = new TextState();
		this._files = { MAIN: this.main };
		this._activeFilename = "MAIN";
		this._activeEditor = "main";
		this._lessonFile = null;
		this._anchorFlashTimer = null;
		this._scrollTarget = null;
		this._scrollRafId = null;

		this._logBuf = [];
		this._microCumDelay = null;
		this._totalDelay = 0;
		this._skipRegions = [];

		this._playMs = 0;
		this._lastWall = 0;
		this._rafId = null;
		this._nextIntIdx = 0;

		this._selAnchorMain = null;

		this._previewDirty = false;
		this._previewRafId = null;
		this._previewDoc = null;
		this._consoleGen = 0;
		this._consoleLines = [];

		this._buildUI();
	}

	_buildUI() {
		const root = document.getElementById("vis-root");
		root.innerHTML = `
        <div id="vis-left">
          <div id="vis-toolbar" class="app-toolbar">
            <button id="btn-play" disabled></button>
            <div class="sep"></div>
            <label>Speed: <input id="speed-slider" type="range" min="1" max="60" value="8" step="0.5"></label>
            <span id="speed-label">8×</span>
            <div class="sep"></div>
            <label><input id="chk-autoscroll" type="checkbox" checked> Auto-scroll</label>
            <label><input id="chk-skip-pauses" type="checkbox" checked> Skip pauses</label>
            <select id="sel-highlight" title="${DIVERGENCE_NO_DATA}"><option value="syntax">Syntax Highlight</option><option value="divergence" disabled>Student Divergence</option></select>
            <span id="divergence-marks" hidden></span>
            <button id="btn-copy-ts" title="Copy link to this moment" style="margin-left:auto" disabled>🔗</button>
            <span id="ts-label" style="color:${CLR.accent};font-family:var(--font-mono);font-size:11px;line-height:1"></span>
            <button id="btn-export-code" title="Export the code as it stands at this moment" style="margin-left:6px" disabled>💾 Export code</button>
          </div>
          <div id="vis-seekbar"><div id="vis-seekfill"></div></div>
          <div id="vis-main">
            <div id="vis-editor-wrap">
              <div id="vis-file-tabs"></div>
              <pre id="vis-editor" class="fv-editor"></pre>
              <div id="vis-note-banner" hidden><div class="vis-note-text"></div><button class="vis-note-play"></button></div>
            </div>
            <div id="vis-event-log-wrap">
              <button class="pane-title vis-log-head" type="button"><span class="pane-collapse"></span><span>Event Log</span></button>
              <div id="vis-event-log"></div>
            </div>
          </div>
        </div>
        <div id="vis-divider" class="drag-divider" title="Drag to resize"></div>
        <div id="vis-right">
          <div id="vis-objectives" hidden>
            <div class="pane-title sp-head">
              <button class="pane-collapse" type="button"></button>
              <span class="sp-label">Project Objectives</span>
            </div>
            <div class="sp-body">
              <iframe class="sp-preview" title="Project objectives" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"></iframe>
            </div>
          </div>
          <div id="vis-objectives-divider" class="drag-divider axis-y" title="Drag to resize"></div>
          <div id="vis-right-main">
            <iframe id="vis-preview" sandbox="allow-scripts allow-same-origin"></iframe>
            <div id="vis-dev-divider" class="drag-divider axis-y" title="Drag to resize"></div>
            <div id="vis-dev-outer">
              <div class="pane-title"><button class="pane-collapse" type="button"></button><span>Dev Tools</span></div>
              <div id="vis-dev-console"></div>
              <pre id="vis-dev-editor"></pre>
            </div>
          </div>
        </div>
        `;

		this.elPlay = document.getElementById("btn-play");
		this.elSpeed = document.getElementById("speed-slider");
		this.elSpeedLbl = document.getElementById("speed-label");
		this.elAutoScroll = document.getElementById("chk-autoscroll");
		this.elSkipPauses = document.getElementById("chk-skip-pauses");
		if (this.elAutoScroll)
			this.elAutoScroll.checked =
				localStorage.getItem("sim-autoscroll") !== "off";
		if (this.elSkipPauses)
			this.elSkipPauses.checked =
				localStorage.getItem("sim-skip-pauses") !== "off";
		this.elNoteBanner = document.getElementById("vis-note-banner");
		this.elNoteText = this.elNoteBanner.querySelector(".vis-note-text");
		this.elNotePlay = this.elNoteBanner.querySelector(".vis-note-play");
		this.elNotePlay.onclick = () => this.togglePlay();
		this._syncPlayButtons();
		this._notes = [];
		this._noteShown = -1;
		this.elRoot = root;
		this.elEditorWrap = document.getElementById("vis-editor-wrap");
		this._media = null;
		this._mediaPos = null;
		this.divergence = new DivergenceView(this);
		this.objectives = new ObjectivesPanel();
		this.elTsLbl = document.getElementById("ts-label");
		this.elTsLbl.addEventListener("mouseenter", () => {
			this.elTsLbl.title = this._hudTs ? tsDayTitle(this._hudTs) : "";
		});
		this.elCopyTs = document.getElementById("btn-copy-ts");
		this.elExport = document.getElementById("btn-export-code");
		if (!/\bElectron\//.test(navigator.userAgent)) this.elExport.remove();
		this.elSeekbar = document.getElementById("vis-seekbar");
		this.elSeekFill = document.getElementById("vis-seekfill");
		this._seekbar = new Seekbar(this, this.elSeekbar, this.elSeekFill);
		this.elDevEditor = document.getElementById("vis-dev-editor");
		this.elDevConsole = document.getElementById("vis-dev-console");
		this.elDevOuter = document.getElementById("vis-dev-outer");
		this.elEventLog = document.getElementById("vis-event-log");
		this.elEventLogWrap = document.getElementById("vis-event-log-wrap");
		const logHead = this.elEventLogWrap.querySelector(".vis-log-head");
		installCollapse({
			host: document.getElementById("vis-main"),
			className: "log-collapsed",
			toggleEl: logHead,
			glyphEl: logHead.querySelector(".pane-collapse"),
			storageKey: "sim-event-log-collapsed",
			legacyShownKey: "sim-event-log",
			what: "the event log",
			glyphs: ["▸", "◂"],
			collapsedByDefault: true,
		});
		this._elRightMain = document.getElementById("vis-right-main");
		this._setDevCollapsed = installCollapse({
			host: this._elRightMain,
			className: "dev-collapsed",
			toggleEl: this.elDevOuter.querySelector(".pane-title"),
			glyphEl: this.elDevOuter.querySelector(".pane-collapse"),
			storageKey: "sim-devtools-collapsed",
			legacyShownKey: "sim-devtools",
			what: "the dev tools",
		});

		this.fileViewer = new FileViewer({
			editorEl: document.getElementById("vis-editor"),
			previewEl: document.getElementById("vis-preview"),
			tabsEl: document.getElementById("vis-file-tabs"),
			onActiveFileChange: (name) => {
				this._switchToFile(name);
				this._renderEditors();
			},
		});
		this.elFileTabs = this.fileViewer._tabsEl;
		this.elEditor = this.fileViewer.editorEl;
		this.elPreview = this.fileViewer.previewEl;
		window.addEventListener("message", (e) => this._onConsoleMessage(e));

		this.elPlay.onclick = () => this.togglePlay();
		this.elCopyTs.onclick = () => this._copyTimestampLink();
		this.elExport.onclick = () => this._exportCode();

		this.elSpeed.addEventListener("input", () => {
			this.speed = parseFloat(this.elSpeed.value);
			this.elSpeedLbl.textContent = `${this.speed.toFixed(0)}×`;
		});

		if (this.elAutoScroll)
			this.elAutoScroll.addEventListener("change", () =>
				localStorage.setItem(
					"sim-autoscroll",
					this.elAutoScroll.checked ? "on" : "off",
				),
			);

		if (this.elSkipPauses)
			this.elSkipPauses.addEventListener("change", () => {
				localStorage.setItem(
					"sim-skip-pauses",
					this.elSkipPauses.checked ? "on" : "off",
				);
				this._seekbar.renderSkips();
			});

		this._initHoverTooltip();
		installDragDivider({
			dividerEl: document.getElementById("vis-divider"),
			targetEl: document.getElementById("vis-right"),
			containerEl: document.getElementById("vis-root"),
			persistKey: "sim-right-pct",
			axis: "x",
		});
		installDragDivider({
			dividerEl: document.getElementById("vis-dev-divider"),
			targetEl: document.getElementById("vis-dev-outer"),
			containerEl: document.getElementById("vis-right-main"),
			persistKey: "sim-dev-pct",
			axis: "y",
		});
	}

	_lookupStudentName(field) {
		if (field == null) return "";
		const key = String(field).trim();
		if (!key) return "";
		const name = this._studentNameMap?.[key];
		return name || key;
	}

	loadFile({
		micro,
		error,
		imageUris,
		resourcesBase,
		lessonFile,
		lessonName,
		interactions,
		studentNameMap,
		seekStep,
		seekTs,
		events,
		fileMap,
		basis,
		imagesBase,
	}) {
		if (error) {
			console.error("expand error:\n" + error);
			return;
		}
		this._imagesBase = imagesBase || "";
		this._notes = noteSteps(micro);
		this._questionEnds = questionEnds(micro, this._notes, interactions);
		this._questionAsked = questionInteractions(
			micro,
			this._notes,
			interactions,
		);
		this._noteShown = -1;
		this._closeMedia();

		this._imageUris = imageUris || {};
		this._resourcesBase = resourcesBase || "";
		this._lessonFile = lessonFile || null;
		this._studentNameMap = studentNameMap || {};
		this.micro = micro;
		this._interactions = (interactions || [])
			.filter((it) => it && typeof it.timestamp === "number")
			.sort((a, b) => a.timestamp - b.timestamp);
		this._nextIntIdx = 0;
		document.title = lessonName ? `Simulator: ${lessonName}` : "Simulator";

		this._tsOrigin = 0;
		let tsOriginIdx = 0;
		for (let i = 0; i < micro.length; i++) {
			const ts = micro[i][2];
			if (ts && ts > 1_000_000_000_000) {
				this._tsOrigin = ts;
				tsOriginIdx = i;
				break;
			}
		}

		this._microCumDelay = new Float64Array(micro.length + 1);
		this._microCumDelay[0] = 0;
		for (let i = 1; i <= micro.length; i++) {
			const prevTs = micro[i - 1]?.[2];
			const nextTs = i < micro.length ? micro[i]?.[2] : prevTs;
			let d = 1;
			if (
				prevTs &&
				nextTs &&
				prevTs > 1_000_000_000_000 &&
				nextTs > prevTs
			) {
				d = nextTs - prevTs;
			}
			this._microCumDelay[i] = this._microCumDelay[i - 1] + Math.max(1, d);
		}
		this._totalDelay = this._microCumDelay[micro.length];
		this._tsOriginCum = this._microCumDelay[tsOriginIdx] || 0;
		this._skipRegions = computeSkipRegions(this._microCumDelay, PAUSE_CAP_MS);
		this._seekbar.renderSkips();

		let targetMs = this._totalDelay;
		if (seekTs != null && seekTs !== "") {
			const ms = this._playMsForTimestamp(seekTs);
			if (ms != null) targetMs = ms;
		} else if (seekStep != null && Number.isFinite(Number(seekStep))) {
			targetMs =
				this._microCumDelay[
					Math.max(
						0,
						Math.min(this.micro.length, Math.floor(Number(seekStep))),
					)
				];
		}
		this.divergence
			.load(fileMap, events, this._lessonFile, basis)
			.catch((e) => console.warn("[Simulator] divergence data failed:", e));
		this.objectives
			.load(fileMap)
			.catch((e) => console.warn("[Simulator] objectives failed:", e));
		this._seekToMs(targetMs);
		this.elPlay.disabled = false;
		if (this.elCopyTs) this.elCopyTs.disabled = !this._tsOrigin;
		if (this.elExport) this.elExport.disabled = !this.micro.length;
	}

	seekToStep(n) {
		if (!this.micro.length) return;
		const idx = Math.max(
			0,
			Math.min(this.micro.length, Math.floor(Number(n) || 0)),
		);
		this._seekToMs(this._microCumDelay[idx]);
	}

	seekToTimestamp(value) {
		const ms = this._playMsForTimestamp(value);
		if (ms != null) this._seekToMs(ms);
	}

	_playMsForTimestamp(value) {
		if (value == null || !this.micro.length) return null;
		const raw = String(value).trim();
		let want = null;
		if (/^\d+$/.test(raw)) {
			let epochMs = Number(raw);
			if (epochMs >= 1_000_000_000 && epochMs < 1_000_000_000_000)
				epochMs *= 1000;
			if (epochMs >= 1_000_000_000_000)
				return epochMs - this._tsOrigin + (this._tsOriginCum || 0);
			if (this._tsOrigin)
				want = fmtTs(this._tsOrigin + epochMs * 1000).slice(-12);
		} else {
			const m = raw.match(
				/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.(\d{1,3}))?$/,
			);
			if (m)
				want = `${m[1].padStart(2, "0")}:${m[2]}:${
					m[3] || "00"
				}.${((m[4] || "") + "000").slice(0, 3)}`;
		}
		if (want == null) return null;
		for (let i = 0; i < this.micro.length; i++) {
			const ts = this.micro[i][2];
			if (!ts || ts < 1_000_000_000_000) continue;
			if (fmtTs(ts).slice(-12) >= want) return this._microCumDelay[i];
		}
		return this._totalDelay;
	}

	_exportEntries() {
		const LP = window.LanguageProfiles;
		const ext = (LP && LP.lessonFileExtension(this._lessonFile)) || ".html";
		return exportFileEntries(this._files, mainExportName(ext));
	}

	async _existingPaths(dirHandle, entries) {
		const found = [];
		for (const entry of entries) {
			const parts = entry.path.split("/");
			const base = parts.pop();
			let dir = dirHandle;
			let ok = true;
			for (const seg of parts) {
				try {
					dir = await dir.getDirectoryHandle(seg);
				} catch {
					ok = false;
					break;
				}
			}
			if (!ok) continue;
			try {
				await dir.getFileHandle(base);
				found.push(entry.path);
			} catch {}
		}
		return found;
	}

	async _writeEntry(dirHandle, entry) {
		const parts = entry.path.split("/");
		const base = parts.pop();
		let dir = dirHandle;
		for (const seg of parts) {
			dir = await dir.getDirectoryHandle(seg, { create: true });
		}
		const fh = await dir.getFileHandle(base, { create: true });
		const writable = await fh.createWritable();
		await writable.write(entry.text);
		await writable.close();
	}

	async _exportCode() {
		const entries = this._exportEntries();
		if (!entries.length) {
			alert("No code to export at this moment.");
			return;
		}
		let dirHandle;
		try {
			dirHandle = await pickFolder("readwrite");
		} catch (e) {
			if (e.name !== "AbortError")
				alert("Could not open folder: " + e.message);
			return;
		}
		try {
			const clashes = await this._existingPaths(dirHandle, entries);
			if (
				clashes.length &&
				!confirm(
					`Overwrite ${clashes.length} existing file(s) in ` +
						`"${dirHandle.name}"?\n\n${clashes.sort().join(", ")}`,
				)
			) {
				return;
			}
			for (const entry of entries) await this._writeEntry(dirHandle, entry);
			const at = (this.elTsLbl.textContent || "").trim();
			console.log(
				`[Simulator] exported ${entries.length} file(s) to ` +
					`"${dirHandle.name}"${at ? " at " + at : ""}: ` +
					entries.map((e) => e.path).join(", "),
			);
			flashButton(
				this.elExport,
				`${entries.length} file${entries.length === 1 ? "" : "s"}`,
				2500,
			);
		} catch (e) {
			alert("Export failed: " + (e.message || e));
		}
	}

	_copyTimestampLink() {
		if (!this._hudTs) return;
		const tsStr = fmtTs(this._hudTs).slice(-12);
		const { lesson, group } = parseToolParams();
		const speed = this.speed !== 8 ? this.speed : null;
		const text = lesson
			? new URL(
					buildToolUrl("simulator.html", {
						lesson,
						group,
						ts: tsStr,
						speed,
					}),
					location.href,
				).href
			: tsStr;
		copyText(text).then((ok) =>
			flashButton(this.elCopyTs, ok ? "Copied" : "Failed", 1200),
		);
	}

	setSpeed(value) {
		const v = Number(value);
		if (!Number.isFinite(v) || v <= 0) return;
		this.speed = v;
		if (this.elSpeed)
			this.elSpeed.value = String(Math.max(1, Math.min(60, v)));
		if (this.elSpeedLbl) this.elSpeedLbl.textContent = `${v.toFixed(0)}×`;
	}

	togglePlay() {
		if (this.playing) this._pause();
		else {
			if (this.micro.length && this._playMs >= this._totalDelay)
				this._seekToMs(0);
			this._play();
		}
	}

	_play() {
		this.playing = true;
		this._syncPlayButtons();
		this._lastWall = performance.now();
		this._rafId = requestAnimationFrame(() => this._raf());
	}

	_pause() {
		this.playing = false;
		if (this._rafId) {
			cancelAnimationFrame(this._rafId);
			this._rafId = null;
		}
		if (this._scrollRafId) {
			cancelAnimationFrame(this._scrollRafId);
			this._scrollRafId = null;
		}
		this._scrollTarget = null;
		this._syncPlayButtons();
	}

	_raf() {
		this._rafId = null;
		if (!this.playing || this._seekbar.seeking) return;
		const now = performance.now();
		const dtSec = (now - this._lastWall) / 1000;
		this._lastWall = now;
		let newPlayMs = Math.min(
			this._totalDelay,
			this._playMs + dtSec * 1000 * Math.max(0.1, this.speed),
		);
		newPlayMs = this._snapPastSkips(newPlayMs);
		let end = this.microIdx;
		while (end < this.micro.length && this._microCumDelay[end] < newPlayMs) {
			end++;
		}
		const stop = pauseStepIn(this.micro, this.microIdx, end);
		if (stop >= 0) end = stop + 1;
		let eventsFired = false;
		while (this.microIdx < end) {
			this._logInteractionsUpTo(
				this._lessonTsAt(this._microCumDelay[this.microIdx]),
			);
			this._handle(this.micro[this.microIdx]);
			this.microIdx++;
			eventsFired = true;
		}
		if (eventsFired) this._syncNote();
		this._playMs = stop >= 0 ? this._microCumDelay[stop] + 0.5 : newPlayMs;
		this._paintHud();
		if (eventsFired) {
			this._renderEditors();
			this._schedulePreview();
		} else if (this.elAutoScroll.checked) {
			this._followCursor();
		}
		if (stop >= 0) {
			this._pause();
			this._updatePreview(true);
			return;
		}
		if (
			this.microIdx >= this.micro.length &&
			this._playMs >= this._totalDelay
		) {
			this.playing = false;
			this._syncPlayButtons();
			this._renderEditors();
			this._schedulePreview();
			return;
		}
		this._rafId = requestAnimationFrame(() => this._raf());
	}

	_paintHud() {
		this._seekbar.drawFrac(
			this._totalDelay ? this._playMs / this._totalDelay : 0,
		);
		if (this._tsOrigin) {
			const ts = this._lessonTsAt(this._playMs);
			this._hudTs = ts;
			this.elTsLbl.textContent = fmtTs(ts).slice(-12, -4);
			this._logInteractionsUpTo(ts);
		}
	}

	_lessonTsAt(cum) {
		return this._tsOrigin + (cum - (this._tsOriginCum || 0));
	}

	_logInteractionsUpTo(ts) {
		const list = this._interactions;
		while (
			this._nextIntIdx < list.length &&
			list[this._nextIntIdx].timestamp <= ts
		)
			this._logInteraction(list[this._nextIntIdx++]);
	}

	_logInteraction(it) {
		const k = INTERACTION_KINDS[it.interaction] || {
			icon: "💬",
			label: "Interaction",
			color: CLR.dim,
		};
		this._log(it.timestamp, `${k.icon}  ${k.label}`, k.color);
	}

	_resetAllFiles() {
		for (const st of Object.values(this._files)) st.reset();
		this._files = { MAIN: this._files["MAIN"] };
		this.main = this._files["MAIN"];
		this._activeFilename = "MAIN";
		this._updateFileTabs();
	}

	_replayCtx() {
		if (this.__ctx) return this.__ctx;
		const vis = this;
		this.__ctx = {
			get main() {
				return vis.main;
			},
			get dev() {
				return vis.dev;
			},
			get selAnchorMain() {
				return vis._selAnchorMain;
			},
			set selAnchorMain(v) {
				vis._selAnchorMain = v;
			},
			get activeFilename() {
				return vis._activeFilename;
			},
			switchToFile: (filename) => vis._switchToFile(filename),
			opensCloses: () =>
				replayOpensCloses(vis._activeFilename, vis._lessonFile),
		};
		return this.__ctx;
	}

	_handle(act) {
		return replayStep(this._replayCtx(), act, {
			log: (ts, text, color) => this._log(ts, text, color),
			flashAnchor: () => this._flashAnchor(),
			onEditor: (target) => {
				this._activeEditor = target;
			},
		});
	}

	_initHoverTooltip() {
		this._hoverTip = new Tooltip({
			createId: "vis-hover-tip",
			offset: { x: 14, y: 18 },
		});

		const showTip = (e, st, fileKey) => {
			const idx = this._charIndexAtPoint(
				e.clientX,
				e.clientY,
				e.currentTarget,
			);
			if (this.divergence.on()) {
				this._hoverTip.hide();
				this.divergence.hover(e, st, idx, fileKey);
				return;
			}
			const ts = idx !== null && idx < st.charTs.length ? st.charTs[idx] : 0;
			if (!ts) {
				this._hoverTip.hide();
				return;
			}
			this._hoverTip.show(e, fmtTs(ts).split("  ")[1] ?? fmtTs(ts));
		};
		const hideTip = () => {
			this._hoverTip.hide();
			this.divergence.hideTip();
		};

		this.elEditor.addEventListener("mousemove", (e) =>
			showTip(
				e,
				this._shown?.state || this.main,
				this._shown?.file || this._activeFilename,
			),
		);
		this.elEditor.addEventListener("mouseleave", hideTip);
		this.elDevEditor.addEventListener("mousemove", (e) =>
			showTip(e, this.dev),
		);
		this.elDevEditor.addEventListener("mouseleave", hideTip);
	}

	_charIndexAtPoint(x, y, root) {
		let range;
		if (document.caretPositionFromPoint) {
			const pos = document.caretPositionFromPoint(x, y);
			if (!pos) return null;
			range = document.createRange();
			range.setStart(pos.offsetNode, pos.offset);
		} else {
			const doc = /** @type {any} */ (document);
			if (doc.caretRangeFromPoint) range = doc.caretRangeFromPoint(x, y);
		}
		if (!range) return null;
		return this._countCharsToNode(
			root,
			range.startContainer,
			range.startOffset,
		);
	}

	_countCharsToNode(root, targetNode, targetOffset) {
		let srcIdx = 0;
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_ALL);
		let node = walker.nextNode();
		while (node) {
			if (node === targetNode) {
				if (node.nodeType !== Node.TEXT_NODE) return srcIdx;
				const p = node.parentElement;
				if (p?.classList.contains("vis-cursor")) return srcIdx;
				if (p?.classList.contains("vis-tab")) return srcIdx;
				return srcIdx + targetOffset;
			}
			if (node.nodeType === Node.TEXT_NODE) {
				const p = node.parentElement;
				if (p?.classList.contains("vis-cursor")) {
					node = walker.nextNode();
					continue;
				}
				if (p?.classList.contains("vis-tab")) {
					srcIdx += 1;
					node = walker.nextNode();
					continue;
				}
				srcIdx += node.textContent.length;
			} else if (node.nodeName === "BR") {
				srcIdx += 1;
			}
			node = walker.nextNode();
		}
		return null;
	}

	_switchToFile(filename) {
		if (!(filename in this._files)) {
			this._files[filename] = new TextState();
		}
		this._activeFilename = filename;
		this.main = this._files[filename];
		if (!this._silent) this._updateFileTabs();
	}

	_updateFileTabs() {
		const keys = visibleFileTabs(this._files, this._activeFilename);
		this.fileViewer.setTabs(keys, this._activeFilename);
	}

	_flashAnchor() {
		if (this._anchorFlashTimer) clearTimeout(this._anchorFlashTimer);
		this.elEditor.classList.add("anchor-flash");
		this._anchorFlashTimer = setTimeout(() => {
			this.elEditor.classList.remove("anchor-flash");
			this._anchorFlashTimer = null;
		}, 500);
	}

	_goToAnchor() {
		const i = this._noteShown;
		if (i < 0 || this.micro[i][4] !== "go-to") return null;
		const dest = goToDestination(this.micro, i);
		const file = dest?.file || this._activeFilename;
		const state = this._files[file];
		const pos = dest && state ? state.anchors[dest.anchor] : undefined;
		return pos == null ? null : { file, state, pos };
	}

	_renderEditors() {
		const goTo = this._goToAnchor();
		const file = goTo ? goTo.file : this._activeFilename;
		const state = goTo ? goTo.state : this.main;
		this._shown = { file, state };
		if (file !== this._activeFilename)
			this.fileViewer.setTabs(visibleFileTabs(this._files, file), file);
		const LP = window.LanguageProfiles;
		const lessonExt = LP ? LP.lessonFileExtension(this._lessonFile) : null;
		const mainFileType =
			langShortId(file, null) || langShortId(lessonExt, null) || "html";
		this.fileViewer.setEditorHtml(
			renderEditorHtml(
				state,
				state === this.main,
				mainFileType,
				this.divergence.shades(state, file),
				goTo ? goTo.pos : null,
			),
		);
		this.elDevEditor.innerHTML = renderEditorHtml(this.dev, true, "none");
		this._syncCursorBlink();
		if (this.elAutoScroll.checked) this._followCursor();
	}

	_syncCursorBlink() {
		const delay = `${-(performance.now() % 1000)}ms`;
		const devActive = this._activeEditor === "dev";
		this.elEditor.classList.toggle("vis-no-blink", devActive);
		this.elDevEditor.classList.toggle("vis-no-blink", !devActive);
		const mc = this.elEditor.querySelector(".vis-cursor");
		if (mc) mc.style.animationDelay = delay;
		const dc = this.elDevEditor.querySelector(".vis-cursor");
		if (dc) dc.style.animationDelay = delay;
	}

	_followCursor() {
		const cur =
			this.elEditor.querySelector(".vis-anchor") ||
			this.elEditor.querySelector(".vis-cursor");
		if (!cur) return;
		const c = this.elEditor;
		const h = c.clientHeight;
		if (!h) return;
		const cRect = c.getBoundingClientRect();
		const curRect = cur.getBoundingClientRect();
		const curTop = curRect.top - cRect.top;
		const topZone = h * 0.18;
		const bottomZone = h * 0.75;
		const restPos = h * 0.45;
		if (curTop >= topZone && curTop <= bottomZone) {
			this._scrollTarget = null;
			return;
		}
		const maxTop = Math.max(0, c.scrollHeight - h);
		const target = Math.max(
			0,
			Math.min(maxTop, c.scrollTop + curTop - restPos),
		);
		if (Math.abs(target - c.scrollTop) < 1) {
			this._scrollTarget = null;
			return;
		}
		if (!this.playing || Math.abs(target - c.scrollTop) > h * 2) {
			if (this._scrollRafId) {
				cancelAnimationFrame(this._scrollRafId);
				this._scrollRafId = null;
			}
			this._scrollTarget = null;
			c.scrollTop = target;
			return;
		}
		this._scrollTarget = target;
		if (this._scrollRafId == null)
			this._scrollRafId = requestAnimationFrame(() => this._scrollStep());
	}

	_scrollStep() {
		this._scrollRafId = null;
		if (this._scrollTarget == null) return;
		const c = this.elEditor;
		const diff = this._scrollTarget - c.scrollTop;
		if (Math.abs(diff) < 1) {
			c.scrollTop = this._scrollTarget;
			this._scrollTarget = null;
			return;
		}
		c.scrollTop = c.scrollTop + diff * 0.12;
		this._scrollRafId = requestAnimationFrame(() => this._scrollStep());
	}

	_schedulePreview() {
		this._previewDirty = true;
		if (!this._previewRafId)
			this._previewRafId = requestAnimationFrame(() => {
				this._previewRafId = null;
				if (this._previewDirty) {
					this._updatePreview();
					this._previewDirty = false;
				}
			});
	}

	_updatePreview(force = false) {
		if (!force && this.playing && this.microIdx % 300 !== 0) {
			this._previewDirty = true;
			return;
		}
		try {
			const html = (this._files[previewFileKey(this._files)] || this.main)
				.text;
			const doc = this._inlineFiles(html) || "";
			if (doc !== this._previewDoc) {
				this._previewDoc = doc;
				this._consoleGen++;
				this._consoleLines = [];
				this._renderConsole();
				this.fileViewer.setPreviewSrcdoc(
					consolePreviewSrcdoc(doc, this._consoleGen),
				);
			}
		} catch (_) {}
		this._previewDirty = false;
	}

	_onConsoleMessage(e) {
		const d = e.data;
		if (!d || d.leoConsole !== this._consoleGen) return;
		if (e.source !== this.elPreview.contentWindow) return;
		this._consoleLines = addConsoleLine(
			this._consoleLines,
			d.level,
			String(d.text),
		);
		this._renderConsole();
	}

	_renderConsole() {
		const el = this.elDevConsole;
		if (!el) return;
		el.innerHTML = "";
		for (const line of this._consoleLines) {
			const row = document.createElement("div");
			row.className = `vis-console-line vis-console-${line.level}`;
			if (line.count > 1) {
				const n = document.createElement("span");
				n.className = "vis-console-count";
				n.textContent = String(line.count);
				row.appendChild(n);
			}
			row.appendChild(document.createTextNode(line.text));
			el.appendChild(row);
		}
		el.scrollTop = el.scrollHeight;
	}

	_inlineFiles(html) {
		const filesMap = { ...this._imageUris };
		for (const [key, st] of Object.entries(this._files)) {
			if (key === "MAIN") continue;
			const base = key.replace(/\\/g, "/").split("/").pop();
			filesMap[base] = st.text;
		}
		if (this._resourcesBase) {
			return buildPreviewSrcdoc(html, filesMap, {}, this._resourcesBase);
		}
		if (!Object.keys(filesMap).length) return html;
		return inlineFilesInHtml(html, filesMap);
	}

	_log(ts, msg, color = CLR.blue) {
		const tShort = ts ? fmtTs(ts).slice(-12) : "??:??:??.???";
		const text = `[${tShort}] ${msg}\n`;
		this._logBuf.push([this.microIdx, text, color]);
		if (!this._silent) this._appendLogEntry(text, color);
	}

	_appendLogEntry(text, color) {
		const span = document.createElement("span");
		span.style.color = color;
		span.textContent = text;
		this.elEventLog.appendChild(span);
		this.elEventLog.scrollTop = this.elEventLog.scrollHeight;
	}

	_clearEventLog() {
		this.elEventLog.innerHTML = "";
	}

	_syncNote() {
		this._syncMedia();
		const i = noteAt(
			this.micro,
			this._notes,
			this.microIdx,
			this._questionEnds,
		);
		if (i === this._noteShown) return;
		this._noteShown = i;
		this.elNoteBanner.hidden = i < 0;
		if (i < 0) return;
		const [, text, , , kind] = this.micro[i];
		if (
			kind === "go-to" &&
			goToTargetsDev(this.micro, i) &&
			this._elRightMain.classList.contains("dev-collapsed")
		)
			this._setDevCollapsed(false, false);
		this.elNoteBanner.dataset.kind = kind || "note";
		const { where, why } =
			kind === "go-to" ? goToNoteParts(text) : { where: text, why: "" };
		this.elNoteText.textContent = noteDisplayText(where);
		const href = kind === "web" ? mediaSrc("web", String(text).trim()) : "";
		if (href) {
			const link = document.createElement("a");
			link.className = "vis-note-link";
			link.href = href;
			link.target = "_blank";
			link.rel = "noopener";
			link.textContent = href;
			this.elNoteText.replaceChildren(link);
		}
		if (
			kind === "image" &&
			mediaSrc("image", text, this._imageUris, this._imagesBase)
		) {
			const open = document.createElement("button");
			open.className = "vis-note-open";
			open.type = "button";
			open.textContent = "Show image";
			open.onclick = () => this._openMedia(i);
			this.elNoteText.append(open);
		}
		if (why) {
			const chip = document.createElement("span");
			chip.className = "vis-note-why";
			chip.textContent = noteDisplayText(why);
			this.elNoteText.append(chip);
		}
		const asked = kind === "question" && this._questionAsked?.get(i);
		const who =
			asked &&
			answeredByText(asked.answered_by, (id) => this._lookupStudentName(id));
		if (who) {
			const line = document.createElement("div");
			line.className = "vis-note-answer";
			line.textContent = `Answered by: ${who}`;
			this.elNoteText.append(line);
		}
	}

	_syncMedia() {
		if (this._media && this.microIdx <= this._media.at) this._closeMedia();
	}

	_closeMedia() {
		this._media?.win.remove();
		this._media = null;
	}

	_openMedia(i) {
		const [, name, , , , pinned] = this.micro[i];
		const src = mediaSrc("image", name, this._imageUris, this._imagesBase);
		if (!src) return;
		this._closeMedia();
		const { win, titleEl, body } = _makeFloatWin({
			className: "float-win vis-media-win",
			onClose: () => this._closeMedia(),
			parent: this.elRoot,
			drag: {
				keepVisible: 80,
				onMove: (left, top) => (this._mediaPos = { left, top }),
			},
		});
		titleEl.textContent = `${pinned ? "📌 " : ""}${name}`;
		titleEl.title = name;
		const img = document.createElement("img");
		img.className = "vis-media-img";
		img.alt = name;
		img.onerror = () => {
			win.style.display = "none";
		};
		img.src = src;
		body.appendChild(img);
		win.style.display = "flex";
		this._placeMedia(win, img);
		this._media = { at: i, win };
	}

	_placeMedia(win, img) {
		const box = this.elEditorWrap.getBoundingClientRect();
		const maxW = Math.max(240, box.width - 40);
		img.style.maxWidth = `${Math.min(maxW, box.width * 0.7)}px`;
		img.style.maxHeight = `${box.height * 0.7}px`;
		const at = this._mediaPos;
		if (at) {
			win.style.left = `${Math.min(at.left, window.innerWidth - 80)}px`;
			win.style.top = `${Math.min(at.top, window.innerHeight - 30)}px`;
			return;
		}
		win.style.right = `${window.innerWidth - box.right + 20}px`;
		win.style.top = `${box.top + box.height / 2}px`;
		win.style.transform = "translateY(-50%)";
	}

	_syncPlayButtons() {
		for (const btn of [this.elPlay, this.elNotePlay]) {
			btn.textContent = this.playing ? "❚❚" : "▶︎";
			btn.title = this.playing ? "Pause" : "Play";
			btn.classList.toggle("playing", this.playing);
		}
	}

	_applyNoteColors(colors) {
		if (!colors) return;
		const root = document.getElementById("vis-root");
		const set = (name, value) => {
			if (typeof value === "string" && /^#[0-9a-f]{3,8}$/i.test(value))
				root.style.setProperty(name, value);
		};
		set("--sim-note-bg", colors.note);
		set("--sim-question-bg", colors.question);
		set("--sim-goto-bg", colors.goTo);
		set("--sim-goto-fg", colors.goToText);
		set("--sim-image-bg", colors.image);
	}

	_snapPastSkips(playMs) {
		if (!this.elSkipPauses || !this.elSkipPauses.checked) return playMs;
		for (const r of this._skipRegions) {
			if (playMs > r.start && playMs < r.end)
				return Math.min(r.end + 0.5, this._totalDelay);
		}
		return playMs;
	}

	_seekToMs(playMs) {
		if (!this.micro.length) return;
		this._playMs = this._snapPastSkips(
			Math.max(0, Math.min(this._totalDelay, playMs)),
		);

		this._silent = true;
		this.microIdx = 0;
		this._resetAllFiles();
		this.dev.reset();
		this._activeEditor = "main";
		this._selAnchorMain = null;
		this._logBuf = [];
		this._nextIntIdx = 0;
		while (
			this.microIdx < this.micro.length &&
			this._microCumDelay[this.microIdx] < this._playMs
		) {
			this._logInteractionsUpTo(
				this._lessonTsAt(this._microCumDelay[this.microIdx]),
			);
			this._handle(this.micro[this.microIdx]);
			this.microIdx++;
		}
		this._logInteractionsUpTo(this._lessonTsAt(this._playMs));
		this._silent = false;
		this._updateFileTabs();
		this._syncNote();

		this._clearEventLog();
		const frag = document.createDocumentFragment();
		for (const [, text, color] of this._logBuf) {
			const span = document.createElement("span");
			span.style.color = color;
			span.textContent = text;
			frag.appendChild(span);
		}
		this.elEventLog.appendChild(frag);
		this.elEventLog.scrollTop = this.elEventLog.scrollHeight;

		this._renderEditors();
		this._updatePreview(true);
		this._paintHud();
	}
}

if (typeof module !== "undefined" && module.exports) {
	module.exports = {
		addConsoleLine,
		computeSkipRegions,
		consolePreviewSrcdoc,
		exportFileEntries,
		goToDestination,
		goToNoteParts,
		goToTargetsDev,
		leoConsoleHook,
		mainExportName,
		mediaSrc,
		PAUSE_CAP_MS,
		noteAt,
		noteDisplayText,
		noteSteps,
		questionEnds,
		questionInteractions,
		answeredByText,
		pauseStepIn,
		simLogUrlAllowed,
		tsDayTitle,
		withLogNotes,
		previewFileKey,
		visibleFileTabs,
		withHeadScript,
	};
}
