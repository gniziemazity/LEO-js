"use strict";

let vis;

let _visReady = null;
let _pendingVisData = null;

window.__leoApplySimulatorData = ({ log, ...extra } = {}) => {
	const data = _simLogPayload(log, extra);
	if (!data) return;
	if (_visReady) _visReady(data);
	else _pendingVisData = data;
};

const _SIM_LOG_SKIP = new Set(["diff_marks.json"]);
const _SIM_LOG_RANK = (name) => {
	const n = name.toLowerCase();
	if (n.endsWith(".log")) return 0;
	if (n === "log.json") return 1;
	if (n.endsWith("_log.json")) return 2;
	if (n.includes("log")) return 3;
	return 4;
};

let _noteColors = null;

window.__leoApplyNoteColors = (colors) => {
	_noteColors = colors;
	if (vis) vis._applyNoteColors(colors);
};

async function _simReadImageUris(pathMap) {
	const imageUris = {};
	await Promise.all(
		[...pathMap.entries()]
			.filter(([p]) => IMAGE_EXT.test(p))
			.map(async ([, f]) => {
				try {
					imageUris[f.name] = await readFileDataUri(f);
				} catch {}
			}),
	);
	return imageUris;
}

async function _simReadStudentNameMap(pathMap) {
	const entry = [...pathMap.entries()].find(
		([p]) => /students\.csv$/i.test(p) || /name_map\.csv$/i.test(p),
	);
	if (!entry) return {};
	try {
		const text = await readFileText(entry[1]);
		return parseStudentIdNameMap(text);
	} catch {
		return {};
	}
}

function _simLogPayload(data, extra) {
	const events = data?.events || data?.keyPresses || [];
	if (!Array.isArray(events) || !events.length) return null;
	return {
		micro: expandEvents(withLogNotes(events)),
		events,
		error: null,
		lessonFile: data?.lessonFile || null,
		interactions: events.filter((e) => e.interaction),
		...extra,
	};
}

async function _simLoadFromFileMap(
	pathMap,
	lessonName,
	loadFromData,
	seekStep,
	seekTs,
	imagesBase = "",
) {
	const isLogCandidate = (f) => {
		const n = f.name.toLowerCase();
		return (
			n.endsWith(".log") || (n.endsWith(".json") && !_SIM_LOG_SKIP.has(n))
		);
	};
	const candidates = [...pathMap.entries()]
		.filter(([p, f]) => {
			if (!isLogCandidate(f)) return false;
			if (!p.includes("/")) return true;
			return /^anon_(ids|names)\/log\.(json|log)$/i.test(p);
		})
		.map(([, f]) => f)
		.sort((a, b) => _SIM_LOG_RANK(a.name) - _SIM_LOG_RANK(b.name));
	if (!candidates.length) return false;
	for (const file of candidates) {
		try {
			const text =
				typeof file.text === "function"
					? await file.text()
					: await readFileText(file);
			const payload = _simLogPayload(JSON.parse(text), {
				imagesBase,
				lessonName,
				seekStep,
				seekTs,
				fileMap: pathMap,
				basis: parseToolParams().basis,
			});
			if (!payload) continue;
			payload.imageUris = await _simReadImageUris(pathMap);
			payload.studentNameMap = await _simReadStudentNameMap(pathMap);
			loadFromData(payload);
			return true;
		} catch {}
	}
	return false;
}

async function _trySimAutoloadFromLogUrl(raw, loadFromData, seekStep, seekTs) {
	let url;
	try {
		url = new URL(raw, location.href);
	} catch {
		return false;
	}
	if (!simLogUrlAllowed(url, location.origin)) {
		console.warn("[Simulator] log URL not allowed:", url.href);
		return false;
	}
	const r = await fetch(url);
	if (!r.ok) return false;
	const name = decodeURIComponent(url.pathname.split("/").pop() || "log");
	const payload = _simLogPayload(await r.json(), {
		imagesBase: new URL("images/", url).href,
		lessonName: name.replace(/\.(log|json)$/i, ""),
		seekStep,
		seekTs,
	});
	if (!payload) return false;
	loadFromData(payload);
	return true;
}

async function _trySimAutoloadFromUrlParams(loadFromData, seekStep, seekTs) {
	const { lesson, group } = parseToolParams();
	if (!lesson) return false;
	const ds = await loadLessonDataSource({ lesson, group });
	if (!ds) return false;
	await ds.load();
	return _simLoadFromFileMap(
		ds.files,
		ds.rootName || lesson,
		loadFromData,
		seekStep,
		seekTs,
		ds.rootUrl ? new URL("plans/images/", ds.rootUrl).href : "",
	);
}

document.addEventListener("DOMContentLoaded", async () => {
	try {
		await window.LanguageProfiles.initProfiles();
	} catch (e) {
		console.warn(
			"Language profiles failed to load; syntax highlighting disabled.",
			e,
		);
	}
	vis = new Simulator();
	vis._applyNoteColors(_noteColors);

	const landing = document.getElementById("lv-landing");
	const btnOpen = document.getElementById("btn-open-log");
	const btnFolder = document.getElementById("btn-open-folder");

	function loadFromData(data) {
		landing.style.display = "none";
		vis.loadFile(data);
	}

	_visReady = loadFromData;
	if (_pendingVisData) {
		loadFromData(_pendingVisData);
		_pendingVisData = null;
	}

	const params = parseToolParams();
	const logUrl = new URLSearchParams(location.search).get("log");

	let urlAutoloaded = false;
	if (params.lesson || logUrl) {
		showLoading(true);
		try {
			urlAutoloaded = logUrl
				? await _trySimAutoloadFromLogUrl(
						logUrl,
						loadFromData,
						params.step,
						params.ts,
					)
				: await _trySimAutoloadFromUrlParams(
						loadFromData,
						params.step,
						params.ts,
					);
		} catch (e) {
			console.warn("[Simulator] URL-param autoload failed:", e);
		}
		showLoading(false);
		if (!urlAutoloaded) landing.style.display = "";
	}

	try {
		if (params.speed != null) vis.setSpeed(params.speed);
		if (!urlAutoloaded && vis.micro.length) {
			if (params.ts != null) vis.seekToTimestamp(params.ts);
			else if (params.step != null) vis.seekToStep(params.step);
		}
		if (params.autoplay && vis.micro.length && !vis.playing) vis.togglePlay();
	} catch (e) {
		console.warn("[Simulator] seek/autoplay failed:", e);
	}

	btnFolder.addEventListener("click", async () => {
		try {
			const dirHandle = await pickFolder();
			const files = [];
			const pathMap = new Map();
			await readDirHandle(dirHandle, "", pathMap, files);
			const loaded = await _simLoadFromFileMap(
				pathMap,
				dirHandle.name,
				loadFromData,
			);
			if (!loaded) alert("No JSON log file with events found.");
		} catch (e) {
			if (e.name !== "AbortError")
				alert("Could not open folder: " + e.message);
		}
	});

	btnOpen.addEventListener("click", async () => {
		try {
			const [fh] = await pickFiles({
				types: [
					{
						description: "Log files",
						accept: { "application/json": [".json", ".log"] },
					},
				],
			});
			if (!fh) return;
			const file = await fh.getFile();
			const payload = _simLogPayload(JSON.parse(await file.text()));
			if (!payload) {
				alert("No events found in that log file.");
				return;
			}
			loadFromData(payload);
		} catch (e) {
			if (e.name !== "AbortError") alert("Failed to load log: " + e.message);
		}
	});
});
