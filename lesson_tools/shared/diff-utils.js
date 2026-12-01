"use strict";

const DIFF_METHODS = [
	{
		key: "ideal",
		label: "Ideal",
		filename: "diff_marks_ideal.json",
		isCurated: true,
		isStar: false,
		baseMethod: null,
		requiresKeylog: false,
		selectable: true,
	},
	{
		key: "minimal",
		label: "Minimal",
		filename: "diff_marks_minimal.json",
		isCurated: true,
		isStar: false,
		baseMethod: null,
		requiresKeylog: false,
		selectable: true,
	},
	{
		key: "leo_star",
		label: "Leo*",
		filename: "diff_marks_leo_star.json",
		isCurated: false,
		isStar: true,
		baseMethod: "leo",
		requiresKeylog: true,
		selectable: true,
	},
	{
		key: "lcs",
		label: "LCS",
		filename: "diff_marks_lcs.json",
		isCurated: false,
		isStar: false,
		baseMethod: "lcs",
		requiresKeylog: false,
		selectable: true,
	},
	{
		key: "git",
		label: "Git",
		filename: "diff_marks_git.json",
		isCurated: false,
		isStar: false,
		baseMethod: "git",
		requiresKeylog: false,
		selectable: true,
	},
];

const DIFF_MARKS_FILES = Object.fromEntries(
	DIFF_METHODS.map((m) => [m.key, m.filename]),
);

const REMARKS_BASES = DIFF_METHODS.filter((m) => m.selectable).map((m) => ({
	key: m.key,
	label: m.label,
}));

const CURATED_MODES = new Set(
	DIFF_METHODS.filter((m) => m.isCurated).map((m) => m.key),
);

const DIFF_MARKS_PRIORITY = ["ideal", "minimal", "leo_star"];

const REMARKS_STAMP = String.raw`(?:_(?:\d{8}-\d{6}|\d{10,}))?`;

function remarksFileRe(basis) {
	return new RegExp(String.raw`^remarks_${basis}${REMARKS_STAMP}\.xlsx$`, "i");
}

function remarksStampOf(name) {
	const m = String(name).match(
		new RegExp(String.raw`^remarks.*?(${REMARKS_STAMP})\.xlsx$`, "i"),
	);
	return m ? m[1] : "";
}

function remarksBasisOf(name) {
	const m = String(name).match(
		new RegExp(
			String.raw`^remarks_([a-z0-9_]+?)${REMARKS_STAMP}\.xlsx$`,
			"i",
		),
	);
	return m ? m[1].toLowerCase() : null;
}

const WORKING_REMARKS_RE = new RegExp(
	String.raw`^remarks${REMARKS_STAMP}\.xlsx$`,
	"i",
);

function remarksNewestFirst(a, b) {
	const sa = remarksStampOf(a.name);
	const sb = remarksStampOf(b.name);
	if (sa !== sb) return sa < sb ? 1 : -1;
	return (b.lastModified || 0) - (a.lastModified || 0);
}

function _newestRemarks(files, re) {
	return (
		files.filter((f) => re.test(f.name)).sort(remarksNewestFirst)[0] || null
	);
}

function pickRemarksFiles(files, { lessonName } = {}) {
	const xlsx = files.filter((f) => /\.xlsx$/i.test(f.name));
	const basisFiles = new Map();
	for (const { key } of REMARKS_BASES) {
		const f = _newestRemarks(xlsx, remarksFileRe(key));
		if (f) basisFiles.set(key, f);
	}
	let fallback = _newestRemarks(xlsx, WORKING_REMARKS_RE);
	if (!fallback && lessonName) {
		const lesson = String(lessonName).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		fallback = _newestRemarks(xlsx, remarksFileRe(lesson));
	}
	if (!fallback && !basisFiles.size) {
		fallback = _newestRemarks(xlsx, /remarks/i);
	}
	return { basisFiles, fallback };
}

function defaultBasis(basisFiles, wanted = null) {
	if (wanted && basisFiles.has(wanted)) return wanted;
	for (const key of DIFF_MARKS_PRIORITY) if (basisFiles.has(key)) return key;
	for (const { key } of REMARKS_BASES) if (basisFiles.has(key)) return key;
	return null;
}

function renderBasisSelect(container, basisFiles, active, onChange, opts = {}) {
	container.innerHTML = "";
	const options = REMARKS_BASES.filter(({ key }) => basisFiles.has(key));
	if (!options.length) return null;
	const label = document.createElement("label");
	if (opts.labelClass) label.className = opts.labelClass;
	label.appendChild(document.createTextNode("Marks:"));
	const select = document.createElement("select");
	select.id = "basis-select";
	if (opts.selectClass) select.className = opts.selectClass;
	for (const { key, label: text } of options) {
		const opt = document.createElement("option");
		opt.value = key;
		opt.textContent = text;
		select.appendChild(opt);
	}
	select.value = basisFiles.has(active) ? active : options[0].key;
	const syncCurated = () =>
		select.classList.toggle("is-curated", CURATED_MODES.has(select.value));
	syncCurated();
	select.addEventListener("change", () => {
		syncCurated();
		onChange(select.value);
	});
	label.appendChild(select);
	container.appendChild(label);
	return select.value;
}

const LANG_COL_DEFS = [
	{
		key: "html",
		label: "HTML",
		header: "HTML (E)",
		descHeader: "HTML (E) Desc",
	},
	{ key: "css", label: "CSS", header: "CSS (E)", descHeader: "CSS (E) Desc" },
	{ key: "js", label: "JS", header: "JS (E)", descHeader: "JS (E) Desc" },
	{ key: "py", label: "Py", header: "Py (E)", descHeader: "Py (E) Desc" },
];

function readRemarksSheet(buf, opts = {}) {
	const wb = XLSX.read(buf, { type: "array", ...opts });
	const sheetName = wb.Sheets["Remarks"] ? "Remarks" : wb.SheetNames[0];
	const ws = wb.Sheets[sheetName];
	return { wb, sheetName, ws, ...remarksSheetTable(ws) };
}

function remarksSheetTable(ws) {
	const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
	const hdr = (rows[0] || []).map((h) => String(h || "").trim());
	return { rows, hdr };
}

function remarksScoreCols(hdr) {
	const follow = hdr.indexOf("Follow (E)");
	if (follow !== -1) {
		return {
			pct: follow,
			desc: hdr.indexOf("Follow (E) Desc"),
			isSimilarity: false,
		};
	}
	const sim = hdr.indexOf("Similarity");
	return {
		pct: sim,
		desc: sim === -1 ? -1 : hdr.indexOf("Similarity Desc"),
		isSimilarity: sim !== -1,
	};
}

function remarksLangCols(hdr) {
	return LANG_COL_DEFS.map((def) => ({
		...def,
		pct: hdr.indexOf(def.header),
		desc: hdr.indexOf(def.descHeader),
	})).filter((c) => c.pct !== -1 || c.desc !== -1);
}

function followEventKey(ev) {
	return `${ev.kind}|${ev.token}|${ev.ts}`;
}

function tagEventLangs(events, langEvents) {
	const langOf = new Map();
	for (const ev of langEvents) langOf.set(followEventKey(ev), ev.lang);
	for (const ev of events) {
		const lang = langOf.get(followEventKey(ev));
		if (lang) ev.lang = lang;
	}
}

function basisToDiffMode(basisKey) {
	if (!basisKey) return null;
	return basisKey in DIFF_MARKS_FILES ? basisKey : null;
}

function _cssVar(name) {
	return getComputedStyle(document.documentElement)
		.getPropertyValue(name)
		.trim();
}

function _hexToRgba(hex, a) {
	let h = hex.replace(/^#/, "");
	if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
	const r = parseInt(h.slice(0, 2), 16);
	const g = parseInt(h.slice(2, 4), 16);
	const b = parseInt(h.slice(4, 6), 16);
	return `rgba(${r},${g},${b},${a})`;
}

const THEME = {
	blue: _cssVar("--clr-accent"),
	orange: _cssVar("--clr-orange"),
	yellow: _cssVar("--clr-yellow"),
	green: _cssVar("--clr-green"),
	purple: _cssVar("--clr-purple"),
	red: _cssVar("--clr-red"),
	gray: _cssVar("--clr-gray"),
	muted: _cssVar("--clr-muted"),
	border: _cssVar("--clr-border"),
	artefactOk: _cssVar("--clr-artefact-ok"),
	label: _cssVar("--clr-label"),
	bg: _cssVar("--clr-bg"),
	barTrack: _cssVar("--clr-bar-track"),
	paleRed: _cssVar("--clr-pale-red"),
	neg: _cssVar("--clr-neg"),
	textStrong: _cssVar("--clr-text"),
	textFaint: _cssVar("--clr-text-faint"),
	codeMuted: _cssVar("--clr-code-muted"),
	black: _cssVar("--clr-black"),
	white: _cssVar("--clr-white"),
	ghostPair: _cssVar("--clr-ghost-pair"),
	chartBg: _cssVar("--clr-chart-bg"),
	chartGrid: _cssVar("--clr-chart-grid"),
	chartGridFaint: _cssVar("--clr-chart-grid-faint"),
	chartText: _cssVar("--clr-chart-text"),
	chartBorder: _cssVar("--clr-chart-border"),
	chartBarBorder: _cssVar("--clr-chart-bar-border"),
	chartDatasetFill: _cssVar("--clr-chart-dataset-fill"),
	chartAxisLine: _cssVar("--clr-chart-axis-line"),
	chartAxisText: _cssVar("--clr-chart-axis-text"),
	chartAxisTick: _cssVar("--clr-chart-axis-tick"),
	chartKpmActive: _cssVar("--clr-chart-kpm-active"),
	chartKpmSession: _cssVar("--clr-chart-kpm-session"),
	chartCumulative: _cssVar("--clr-chart-cumulative"),
	chartCumulativeFill: _cssVar("--clr-chart-cumulative-fill"),
	chartInsertMarker: _cssVar("--clr-chart-insert-marker"),
	chartDotMutedFill: _cssVar("--clr-chart-dot-muted-fill"),
	chartDotMutedStroke: _cssVar("--clr-chart-dot-muted-stroke"),
	tipBgBlue: _cssVar("--clr-tip-bg-blue"),
	tipBgOrange: _cssVar("--clr-tip-bg-orange"),
	tipBgGreen: _cssVar("--clr-tip-bg-green"),
};

const INTERACTION_KINDS = {
	"teacher-question": {
		icon: "❓",
		label: "Teacher Question",
		color: THEME.blue,
	},
	"student-question": {
		icon: "🙋",
		label: "Student Question",
		color: THEME.orange,
	},
	"providing-help": { icon: "🤝", label: "Provided Help", color: THEME.green },
};

const LANG_COLORS = {
	html: THEME.red,
	htm: THEME.red,
	css: THEME.blue,
	js: THEME.orange,
	py: THEME.purple,
};

function langColorFor(key) {
	if (!key) return null;
	let k = String(key).toLowerCase();
	if (k === "javascript") k = "js";
	else if (k === "python") k = "py";
	return LANG_COLORS[k] || null;
}

const MARK_COLORS = {
	missing: _cssVar("--clr-mark-missing"),
	extra: _cssVar("--clr-mark-extra"),
	ghost_extra: _cssVar("--clr-mark-ghost"),
	comment: _cssVar("--clr-mark-comment"),
};

function markColorFor(key) {
	if (!key) return null;
	const k = key === "extra-star" ? "ghost_extra" : key;
	return MARK_COLORS[k] || null;
}

function parseCsv(text) {
	const lines = String(text || "")
		.replace(/^\uFEFF/, "")
		.split(/\r?\n/)
		.filter(Boolean);
	if (lines.length < 2) return { header: [], rows: [], delim: "," };
	const delim = lines[0].includes(";") ? ";" : ",";
	const cells = (line) =>
		line.split(delim).map((s) => s.trim().replace(/^"|"$/g, ""));
	return { header: cells(lines[0]), rows: lines.slice(1).map(cells), delim };
}

async function readCsvText(file) {
	const buf = await file.arrayBuffer();
	const bytes = new Uint8Array(buf);
	const stripBom = (s) => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);
	try {
		return stripBom(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
	} catch (e) {}
	try {
		return stripBom(new TextDecoder("windows-1252").decode(bytes));
	} catch (e) {}
	return stripBom(new TextDecoder("latin1").decode(bytes));
}

function parseStudentIdNameMap(text) {
	const map = {};
	const { header, rows } = parseCsv(text);
	const idIdx = header.findIndex((h) => /student.?id|^id$/i.test(h));
	const nameIdx = header.findIndex((h) => /student.?name|^name$/i.test(h));
	const alterIdx = header.findIndex((h) => /alter.?ego/i.test(h));
	const valIdx = nameIdx !== -1 ? nameIdx : alterIdx;
	if (idIdx === -1 || valIdx === -1) return map;
	for (const parts of rows) {
		const id = parts[idIdx];
		const name = parts[valIdx];
		if (id && name) map[id] = name;
	}
	return map;
}

function parseAlterEgoMap(text, { keyTransform } = {}) {
	const map = {};
	const { header, rows } = parseCsv(text);
	const nameIdx = header.findIndex((h) => /student.?name|^name$/i.test(h));
	const alterIdx = header.findIndex((h) => /alter.?ego/i.test(h));
	if (nameIdx === -1 || alterIdx === -1) return map;
	for (const parts of rows) {
		const realName = parts[nameIdx];
		const alterEgo = parts[alterIdx];
		if (realName && alterEgo) {
			map[keyTransform ? keyTransform(realName) : realName] = alterEgo;
		}
	}
	return map;
}

function getFileExt(name) {
	if (!name) return "";
	const m = String(name).match(/\.[^./\\]+$/);
	return m ? m[0].slice(1).toLowerCase() : "";
}

const _SHORT_ID_BY_EXT = {
	html: "html",
	htm: "html",
	css: "css",
	js: "js",
	ts: "ts",
	tsx: "ts",
	py: "py",
	json: "json",
};

function langShortId(name, fallback = "html") {
	return _SHORT_ID_BY_EXT[getFileExt(name)] || fallback;
}

const IMAGE_EXT = /\.(png|jpe?g|gif|svg|webp|ico|bmp)$/i;
const MEDIA_EXT =
	/\.(png|jpe?g|gif|svg|webp|ico|bmp|mp3|wav|ogg|m4a|aac|flac|mp4|webm|ogv|mov)$/i;
const CODE_EXT = /\.(html|htm|css|js|ts|tsx|py|json)$/i;
const ARTEFACT_NAME = /(^|\/)diff_marks[^/]*$/i;
const DOC_EXT = /\.docx$/i;

function isCodeFile(nameOrPath) {
	const s = String(nameOrPath);
	return CODE_EXT.test(s) && !ARTEFACT_NAME.test(s);
}

async function pickFolder(mode = "read") {
	return window.showDirectoryPicker({ mode });
}

async function pickFiles(opts = {}) {
	const handles = await window.showOpenFilePicker(opts);
	return handles || [];
}

function parseToolParams(search = location.search) {
	const p = new URLSearchParams(search);
	const lesson = p.get("lesson") || null;
	const group = p.get("group") || null;
	const id = p.get("id") || null;
	const mode = p.get("mode") || null;
	const basis = p.get("basis") || null;
	const title = p.get("title") || null;
	const parseIdList = (raw) =>
		raw
			? raw
					.split(",")
					.map((s) => s.trim())
					.filter(Boolean)
			: null;
	const ids = parseIdList(p.get("ids"));
	const star = parseIdList(p.get("star"));
	const stepRaw = p.get("step");
	const step =
		stepRaw != null && stepRaw !== "" && Number.isFinite(Number(stepRaw))
			? Number(stepRaw)
			: null;
	const autoplayRaw = p.get("autoplay");
	const autoplay = autoplayRaw === "1" || autoplayRaw === "true";
	const ts = p.get("ts");
	const speedRaw = p.get("speed");
	const speed =
		speedRaw != null && speedRaw !== "" && Number(speedRaw) > 0
			? Number(speedRaw)
			: null;
	return {
		lesson,
		group,
		id,
		mode,
		basis,
		title,
		ids,
		star,
		step,
		autoplay,
		ts,
		speed,
	};
}

function buildToolUrl(
	target,
	{
		lesson,
		group,
		id,
		mode,
		title,
		ids,
		star,
		step,
		autoplay,
		ts,
		speed,
		basis,
	} = {},
) {
	const params = new URLSearchParams();
	if (lesson) params.set("lesson", lesson);
	if (group) params.set("group", group);
	if (id) params.set("id", id);
	if (mode) params.set("mode", mode);
	if (basis) params.set("basis", basis);
	if (title) params.set("title", title);
	if (ids && ids.length)
		params.set("ids", Array.isArray(ids) ? ids.join(",") : ids);
	if (star && star.length)
		params.set("star", Array.isArray(star) ? star.join(",") : star);
	if (step != null && step !== "") params.set("step", step);
	if (autoplay) params.set("autoplay", "1");
	if (ts != null && ts !== "") params.set("ts", ts);
	if (speed != null && speed !== "") params.set("speed", speed);
	const qs = params.toString();
	return qs ? `${target}?${qs}` : target;
}

function navigateToStudents(args = {}) {
	window.open(buildToolUrl("students.html", args), "_blank");
}
function openInNewTab(url, focus = false) {
	if (focus) {
		const win = window.open(url, "_blank");
		if (win) {
			win.opener = null;
			win.focus();
			return;
		}
	}
	const a = document.createElement("a");
	a.href = url;
	a.target = "_blank";
	a.rel = "noopener";
	document.body.appendChild(a);
	a.click();
	a.remove();
}

function previewBaseTarget(html) {
	const s = String(html || "");
	if (/<base\b[^>]*\btarget\s*=/i.test(s)) return s;
	if (/<base\b/i.test(s))
		return s.replace(/<base\b/i, '<base target="_blank" ');
	const tag = '<base target="_blank">';
	if (/<head\b[^>]*>/i.test(s))
		return s.replace(/(<head\b[^>]*>)/i, "$1" + tag);
	if (/<html\b[^>]*>/i.test(s))
		return s.replace(/(<html\b[^>]*>)/i, "$1" + tag);
	return tag + s;
}

function findInstructionsFile(files) {
	let nested = null;
	for (const [key, f] of files) {
		if (/^instructions\.html?$/i.test(key)) return f;
		if (!nested && /\/instructions\.html?$/i.test(key)) nested = f;
	}
	return nested;
}

function instructionsDoc(html, base) {
	const baseTag = base ? `<base href="${base}">` : "";
	return (
		`<!DOCTYPE html><html><head><meta charset="utf-8">${baseTag}` +
		"<style>body{margin:14px 18px;font-family:sans-serif;font-size:14px;" +
		`line-height:1.6;color:${THEME.textStrong};background:#eef8ef}` +
		"img{max-width:100%;height:auto}</style>" +
		`</head><body>${html}</body></html>`
	);
}

function navigateToDifferentiator(args = {}, focus = false) {
	openInNewTab(buildToolUrl("differentiator.html", args), focus);
}
function navigateToTimeline(args = {}) {
	openInNewTab(buildToolUrl("timeline.html", args));
}

function navigateToSimulator(args = {}) {
	openInNewTab(buildToolUrl("simulator.html", args));
}

async function listServerDir(path) {
	const resp = await fetch(path);
	if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
	return JSON.parse(await resp.text());
}

async function waitForXlsxBundle() {
	if (typeof XLSX !== "undefined") return;
	await new Promise((resolve) => {
		const s = document.querySelector('script[src*="xlsx"]');
		if (s) {
			s.addEventListener("load", resolve, { once: true });
			s.addEventListener("error", resolve, { once: true });
		} else {
			resolve();
		}
	});
}

function showLoading(on) {
	const el = document.getElementById("loading");
	if (el) el.style.display = on ? "flex" : "none";
}

function makeHiddenColsStore(storageKey, set, opts = {}) {
	return {
		load() {
			try {
				const arr = JSON.parse(localStorage.getItem(storageKey) || "null");
				if (!Array.isArray(arr)) return;
				if (opts.clearFirst) set.clear();
				for (const k of arr) {
					const mapped = opts.migrate ? opts.migrate(k) : null;
					if (mapped) for (const m of mapped) set.add(m);
					else set.add(k);
				}
			} catch {}
		},
		save() {
			try {
				localStorage.setItem(storageKey, JSON.stringify([...set]));
			} catch {}
		},
	};
}

function makeColsPanel({
	colHideKeys,
	hiddenCols,
	onChange,
	panelId = "cols-panel",
	btnId = "cols-btn",
}) {
	function outsideClick(e) {
		const panel = document.getElementById(panelId);
		const btn = document.getElementById(btnId);
		if (!panel || !btn) return;
		if (panel.contains(e.target) || btn.contains(e.target)) return;
		panel.hidden = true;
		document.removeEventListener("click", outsideClick, true);
	}
	function render() {
		const panel = document.getElementById(panelId);
		if (!panel) return;
		panel.innerHTML = "";
		for (const { key, label } of colHideKeys) {
			const lab = document.createElement("label");
			const cb = document.createElement("input");
			cb.type = "checkbox";
			cb.checked = !hiddenCols.has(key);
			cb.addEventListener("change", () => {
				if (cb.checked) hiddenCols.delete(key);
				else hiddenCols.add(key);
				onChange();
			});
			lab.appendChild(cb);
			lab.appendChild(document.createTextNode(" " + label));
			panel.appendChild(lab);
		}
	}
	function toggle() {
		const panel = document.getElementById(panelId);
		if (!panel) return;
		if (panel.hidden) {
			render();
			panel.hidden = false;
			setTimeout(() => {
				document.addEventListener("click", outsideClick, true);
			}, 0);
		} else {
			panel.hidden = true;
			document.removeEventListener("click", outsideClick, true);
		}
	}
	return { render, toggle };
}

function diffModeFromFilename(filename) {
	const lower = String(filename || "").toLowerCase();
	for (const [mode, name] of Object.entries(DIFF_MARKS_FILES)) {
		if (lower === name) return mode;
	}
	return null;
}

function defaultDiffModeKey(allMarks, requestedMode = null) {
	const has = (k) => Object.prototype.hasOwnProperty.call(allMarks, k);
	if (requestedMode != null && has(requestedMode)) return requestedMode;
	for (const key of DIFF_MARKS_PRIORITY) if (has(key)) return key;
	return Object.keys(allMarks)[0] ?? null;
}

function escHtml(s) {
	return String(s)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;");
}

function escAttr(s) {
	return escHtml(s).replace(/"/g, "&quot;");
}

function formatLessonObs(text) {
	const s = text == null ? "" : String(text);
	if (!/[<>]/.test(s)) return s;
	const sub = "₀₁₂₃₄₅₆₇₈₉";
	return s.replace(
		/C(\d*)/g,
		(_m, digits) => "🤥" + digits.replace(/\d/g, (d) => sub[+d]),
	);
}

function formatLessonObsHtml(text) {
	return escHtml(formatLessonObs(text))
		.replace(/&lt;/g, "<strong>&lt;</strong>")
		.replace(/&gt;/g, "<strong>&gt;</strong>");
}

function diffStudentTitle(id, name, pct, opts = {}) {
	const decimals = opts.decimals != null ? opts.decimals : 1;
	const fallback = opts.fallback != null ? opts.fallback : "N/A";
	const label = pct != null ? pct.toFixed(decimals) + "%" : fallback;
	return `${id ? id + ". " : ""}${name} (${label})`;
}

function downloadBlob(data, filename, mime) {
	const blob =
		data instanceof Blob
			? data
			: new Blob([data], mime ? { type: mime } : undefined);
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = filename;
	document.body.appendChild(a);
	a.click();
	a.remove();
	URL.revokeObjectURL(url);
}

const _sharedHtmlTip = new Tooltip({
	createId: "shared-html-tip",
	className: "leo-tip",
});

function attachHtmlTip(el, htmlOrFn) {
	_sharedHtmlTip.attachHtml(el, htmlOrFn);
}

function copyText(text) {
	if (navigator.clipboard && navigator.clipboard.writeText) {
		return navigator.clipboard.writeText(text).then(
			() => true,
			() => false,
		);
	}
	const ta = document.createElement("textarea");
	ta.value = text;
	ta.style.position = "fixed";
	ta.style.left = "-9999px";
	document.body.appendChild(ta);
	ta.focus();
	ta.select();
	let ok = false;
	try {
		ok = document.execCommand("copy");
	} catch {}
	ta.remove();
	return Promise.resolve(ok);
}

const _buttonFlashes = new WeakMap();

function flashButton(btn, label, ms = 900) {
	if (!btn) return;
	const prev = _buttonFlashes.get(btn);
	if (prev) clearTimeout(prev.timer);
	const original = prev ? prev.original : btn.textContent;
	btn.textContent = label;
	const timer = setTimeout(() => {
		btn.textContent = original;
		_buttonFlashes.delete(btn);
	}, ms);
	_buttonFlashes.set(btn, { original, timer });
}

function readFileText(file) {
	if (file && typeof file.text === "function") return file.text();
	return new Promise((res, rej) => {
		const r = new FileReader();
		r.onload = (e) => res(e.target.result);
		r.onerror = () => rej(new Error("Could not read: " + file.name));
		r.readAsText(file);
	});
}

async function readFileDataUri(file) {
	if (file && typeof file.url === "string") {
		const r = await fetch(file.url);
		if (!r.ok) throw new Error(`Fetch ${file.url} failed: ${r.status}`);
		const blob = await r.blob();
		return new Promise((res, rej) => {
			const reader = new FileReader();
			reader.onload = (e) => res(e.target.result);
			reader.onerror = () =>
				rej(new Error("Could not read: " + (file.name || file.url)));
			reader.readAsDataURL(blob);
		});
	}
	return new Promise((res, rej) => {
		const r = new FileReader();
		r.onload = (e) => res(e.target.result);
		r.onerror = () => rej(new Error("Could not read: " + file.name));
		r.readAsDataURL(file);
	});
}

async function readFileArray(file) {
	if (file && typeof file.arrayBuffer === "function") {
		const buf = await file.arrayBuffer();
		return new Uint8Array(buf);
	}
	return new Promise((res, rej) => {
		const r = new FileReader();
		r.onload = (e) => res(new Uint8Array(e.target.result));
		r.onerror = () => rej(new Error("Could not read: " + file.name));
		r.readAsArrayBuffer(file);
	});
}

async function readDirHandle(handle, prefix, pathMap, files, opts = {}) {
	const lowercaseKeys = opts.lowercaseKeys === true;
	for await (const [name, entry] of handle) {
		const path = prefix ? `${prefix}/${name}` : name;
		if (entry.kind === "directory") {
			await readDirHandle(entry, path, pathMap, files, opts);
		} else {
			const file = await entry.getFile();
			files.push(file);
			pathMap.set(lowercaseKeys ? path.toLowerCase() : path, file);
		}
	}
}

const TOKEN_RE_SRC = "[a-zA-Z0-9]+|[^\\s]";
function newTokenRegex() {
	return new RegExp(TOKEN_RE_SRC, "gu");
}

const OBS_COL_RE = /^obs\.?$/i;

function round1(x) {
	return Math.round(x * 10) / 10;
}

function lsGet(key, fallback = null) {
	try {
		const v = localStorage.getItem(key);
		return v === null ? fallback : v;
	} catch (e) {
		return fallback;
	}
}
function lsSet(key, value) {
	try {
		localStorage.setItem(key, value);
	} catch (e) {}
}

function _hmsToSeconds(hms, sessionDate) {
	const m = String(hms || "").match(
		/^(\d{1,2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/,
	);
	if (!m) return null;
	const h = Number(m[1]);
	const mn = Number(m[2]);
	const s = Number(m[3]);
	const frac = m[4] ? Number((m[4] + "000").slice(0, 3)) / 1000 : 0;
	if (sessionDate == null) return h * 3600 + mn * 60 + s + frac;
	const dt = new Date(sessionDate);
	dt.setHours(h, mn, s, Math.round(frac * 1000));
	return dt.getTime() / 1000;
}

const _FOLLOW_DESC_RE =
	/([+-])(.+?)\s+\((\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?)\)(?:\s*~([0-9.]+))?/g;

function parseFollowEvents(descText, sessionDate) {
	const events = [];
	if (!descText) return events;
	const re = new RegExp(_FOLLOW_DESC_RE.source, "g");
	let m;
	while ((m = re.exec(String(descText))) !== null) {
		const rawLabel = m[1] + m[2];
		const ev = {
			label: rawLabel,
			ts: _hmsToSeconds(m[3], sessionDate),
			...parseFollowLabel(rawLabel),
		};
		if (m[4] != null) ev.sim = parseFloat(m[4]);
		events.push(ev);
	}
	return events;
}

function parseSimilarityEvents(descText) {
	const events = [];
	const text = String(descText || "");
	const re =
		/([+-])(.+?)(?:\s+\(x(\d+)\)|\s+\((\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?)\))?(?:\s*~([0-9.]+))?(?=,\s+[+-]|$)/g;
	let m;
	while ((m = re.exec(text)) !== null) {
		const kind = m[1] === "-" ? "missing" : "extra";
		const token = m[2];
		if (m[4]) {
			const ev = { kind, token, ts: _hmsToSeconds(m[4]) };
			if (m[5] != null) ev.sim = parseFloat(m[5]);
			events.push(ev);
		} else {
			const count = m[3] ? parseInt(m[3]) : 1;
			for (let i = 0; i < count; i++) events.push({ kind, token });
		}
	}
	return events;
}

function parseFollowLabel(label) {
	if (label.startsWith("-")) {
		return { kind: "missing", token: label.slice(1).trimStart() };
	}
	if (label.startsWith("+")) {
		const tokenPart = label.slice(1).trimStart();
		if (tokenPart.endsWith("*")) {
			const t = tokenPart.slice(0, -1).trimEnd();
			if (t) return { kind: "extra-star", token: t };
		}
		return { kind: "extra", token: tokenPart };
	}
	return { kind: "normal", token: label };
}

function makeDraggable(handle, target, { keepVisible = 0, onMove: moved } = {}) {
	handle.addEventListener("mousedown", (e) => {
		if (e.button !== 0) return;
		if (e.target.closest && e.target.closest("button, input, select, a"))
			return;
		e.preventDefault();
		const rect = target.getBoundingClientRect();
		Object.assign(target.style, {
			left: `${rect.left}px`,
			top: `${rect.top}px`,
			right: "auto",
			transform: "none",
		});
		const dx = e.clientX - rect.left;
		const dy = e.clientY - rect.top;
		document.body.classList.add("is-dragging-overlay");
		const onMove = (me) => {
			let left = me.clientX - dx;
			let top = me.clientY - dy;
			if (keepVisible) {
				left = Math.min(Math.max(left, 0), window.innerWidth - keepVisible);
				top = Math.min(
					Math.max(top, 0),
					window.innerHeight - handle.offsetHeight,
				);
			}
			target.style.left = `${left}px`;
			target.style.top = `${top}px`;
			if (moved) moved(left, top);
		};
		const onUp = () => {
			document.removeEventListener("mousemove", onMove);
			document.removeEventListener("mouseup", onUp);
			document.body.classList.remove("is-dragging-overlay");
		};
		document.addEventListener("mousemove", onMove);
		document.addEventListener("mouseup", onUp);
	});
}

function _makeFloatWin({
	id,
	className,
	onClose,
	parent = document.body,
	drag,
}) {
	const win = document.createElement("div");
	win.className = className;
	if (id) win.id = id;

	const header = document.createElement("div");
	header.className = "float-win-header";
	const dragHint = document.createElement("span");
	dragHint.className = "float-win-drag";
	dragHint.textContent = "⠿";
	header.appendChild(dragHint);
	const titleEl = document.createElement("span");
	titleEl.className = "float-win-title";
	header.appendChild(titleEl);
	const closeBtn = document.createElement("button");
	closeBtn.className = "float-win-close";
	closeBtn.textContent = "×";
	if (onClose) closeBtn.addEventListener("click", onClose);
	header.appendChild(closeBtn);

	const body = document.createElement("div");
	body.className = "float-win-body";

	win.appendChild(header);
	win.appendChild(body);
	parent.appendChild(win);

	makeDraggable(header, win, drag);

	return { win, header, titleEl, body };
}

async function fetchDiffMarks(fileMap, studentDir, mode) {
	const fname = DIFF_MARKS_FILES[mode];
	if (!fname) return null;
	const entry = fileMap.get(studentDir + fname);
	const studentBase = _studentDirBaseUrl(fileMap, studentDir);
	let text = null;
	if (entry) {
		try {
			text = await readFileText(entry);
		} catch {}
	} else if (studentBase) {
		try {
			const r = await fetch(studentBase + fname);
			if (r.ok) text = await r.text();
		} catch {}
	}
	if (text == null) return null;
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

async function hasDiffMarks(fileMap, studentDir, mode) {
	const fname = DIFF_MARKS_FILES[mode];
	if (!fname) return false;
	if (fileMap.has(studentDir + fname)) return true;
	const studentBase = _studentDirBaseUrl(fileMap, studentDir);
	if (!studentBase) return false;
	try {
		return (await fetch(studentBase + fname, { method: "HEAD" })).ok;
	} catch {
		return false;
	}
}

async function buildDiffPayloadData(fileMap, studentDir) {
	const entries = [...fileMap.entries()];
	const teach = (re) => entries.filter(([p]) => re.test(p) && isCodeFile(p));
	const recoEntries = teach(/^reconstructed\//i);
	const startEntries = teach(/^start\//i);
	const correctEntries = teach(/^correct\//i);
	const teacherEntries = recoEntries.length
		? recoEntries
		: startEntries.length
			? startEntries
			: correctEntries;
	const studentEntries = entries.filter(
		([p]) => p.startsWith(studentDir) && isCodeFile(p),
	);

	const teacherFiles = {};
	for (const [, f] of teacherEntries)
		teacherFiles[f.name] = await readFileText(f);
	const studentFiles = {};
	for (const [, f] of studentEntries)
		studentFiles[f.name] = await readFileText(f);

	const fetchMark = (mode) => fetchDiffMarks(fileMap, studentDir, mode);

	const priorityModes = DIFF_MARKS_PRIORITY.filter(
		(m) => m in DIFF_MARKS_FILES,
	);
	const restModes = Object.keys(DIFF_MARKS_FILES).filter(
		(m) => !priorityModes.includes(m),
	);
	const allMarks = {};
	await Promise.all(
		priorityModes.map(async (mode) => {
			const json = await fetchMark(mode);
			if (json) allMarks[mode] = json;
		}),
	);

	const knownFnames = new Set(
		Object.values(DIFF_MARKS_FILES).map((n) => n.toLowerCase()),
	);
	const customEntries = [];
	for (const [p, f] of entries) {
		if (!p.startsWith(studentDir)) continue;
		if (p.indexOf("/", studentDir.length) !== -1) continue;
		const m = /^diff_marks_(.+)\.json$/i.exec(f.name);
		if (!m || knownFnames.has(f.name.toLowerCase())) continue;
		customEntries.push([m[1], f]);
	}
	await Promise.all(
		customEntries.map(async ([key, f]) => {
			try {
				const json = JSON.parse(await readFileText(f));
				if (json) allMarks[key] = json;
			} catch {}
		}),
	);
	const pendingMarks = Promise.all(
		restModes.map(async (mode) => [mode, await fetchMark(mode)]),
	).then((pairs) => {
		const out = {};
		for (const [mode, json] of pairs) if (json) out[mode] = json;
		return out;
	});

	const imageUris = {};
	for (const [p, f] of entries) {
		if (
			MEDIA_EXT.test(p) &&
			(/^correct\//i.test(p) ||
				/^start\//i.test(p) ||
				p.startsWith(studentDir))
		) {
			if (!imageUris[f.name]) imageUris[f.name] = fileToUrl(f);
		}
	}

	const docUris = {};
	for (const [p, f] of entries) {
		if (
			DOC_EXT.test(p) &&
			!/(^|\/)~\$/.test(p) &&
			(!p.includes("/") ||
				p.startsWith(studentDir) ||
				/^correct\//i.test(p) ||
				/^start\//i.test(p) ||
				/^reconstructed\//i.test(p))
		) {
			if (!docUris[f.name]) docUris[f.name] = fileToUrl(f);
		}
	}

	const teacherBaseUrl = _deriveHttpBaseUrl(teacherEntries);
	const studentBaseUrl = _deriveHttpBaseUrl(studentEntries);

	return {
		teacherFiles,
		studentFiles,
		allMarks,
		pendingMarks,
		imageUris,
		docUris,
		teacherBaseUrl,
		studentBaseUrl,
	};
}

function _deriveHttpBaseUrl(entries) {
	for (const [, f] of entries) {
		if (f && typeof f.url === "string" && /^https?:/i.test(f.url)) {
			return f.url.replace(/[^/]*$/, "");
		}
	}
	return null;
}

function _studentDirBaseUrl(fileMap, studentDir) {
	for (const [p, f] of fileMap) {
		if (!p.startsWith(studentDir)) continue;
		if (p.slice(studentDir.length).includes("/")) continue;
		if (f && typeof f.url === "string" && /^https?:/i.test(f.url)) {
			return f.url.replace(/[^/]*$/, "");
		}
	}
	return null;
}

function fileToUrl(file) {
	if (file && typeof file.url === "string") return file.url;
	return URL.createObjectURL(file);
}

function _buildDiffPayload(data) {
	const allMarks = data.allMarks ?? {};
	const defaultMode = defaultDiffModeKey(allMarks);
	const defaultMarks = defaultMode != null ? allMarks[defaultMode] : null;
	return {
		teacherFiles: data.teacherFiles ?? {},
		studentFiles: data.studentFiles ?? {},
		imageUris: data.imageUris ?? {},
		docUris: data.docUris ?? {},
		allMarks,
		pendingMarks: data.pendingMarks ?? null,
		mode: defaultMode,
		teacherMarks: defaultMarks?.teacher_files ?? null,
		studentMarks: defaultMarks?.student_files ?? null,
		title: data.title,
		teacherBaseUrl: data.teacherBaseUrl ?? null,
		studentBaseUrl: data.studentBaseUrl ?? null,
	};
}
