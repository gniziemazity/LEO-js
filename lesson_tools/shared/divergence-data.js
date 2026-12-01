"use strict";

const DIVERGENCE_STEP_PCT = 10;
const DIVERGENCE_SEEK_BINS = 200;

function divergenceFileKey(markFile) {
	return /^reconstructed\./i.test(markFile) ? "MAIN" : markFile;
}

function divergenceStudentDirs(paths) {
	const dirs = new Set();
	for (const p of paths) {
		const m = /^(anon_ids\/[^/]+\/)/.exec(p);
		if (m) dirs.add(m[1]);
	}
	return [...dirs];
}

function eachMissing(marks, fn) {
	for (const [file, list] of Object.entries(marks?.teacher_files || {})) {
		const key = divergenceFileKey(file);
		for (const m of list) if (m.label === "missing") fn(key, m);
	}
}

function divergenceShade(n, max) {
	if (!n || !max) return 0;
	const steps = 100 / DIVERGENCE_STEP_PCT;
	return Math.max(1, Math.round((n / max) * steps)) * DIVERGENCE_STEP_PCT;
}

function divergenceSpots(marksList) {
	const perFile = new Map();
	const missing = marksList.map(() => 0);
	let max = 0;
	marksList.forEach((marks, who) => {
		eachMissing(marks, (key, m) => {
			missing[who]++;
			let at = perFile.get(key);
			if (!at) perFile.set(key, (at = new Map()));
			for (let p = m.start; p < m.end; p++) {
				let spot = at.get(p);
				if (!spot)
					at.set(p, (spot = { token: m.token, students: [], marks: [] }));
				if (spot.students[spot.students.length - 1] === who) continue;
				spot.students.push(who);
				spot.marks.push(m);
				if (spot.students.length > max) max = spot.students.length;
			}
		});
	});
	return { perFile, max, missing };
}

function divergenceTipRows(spot, students) {
	return spot.students
		.map((who, k) => ({
			...students[who],
			typed: spot.marks[k].paired_with?.token ?? null,
		}))
		.sort(
			(a, b) =>
				a.missing - b.missing ||
				a.id.localeCompare(b.id, undefined, { numeric: true }),
		);
}

function divergenceStudentAt(mark) {
	const p = mark && mark.paired_with;
	if (!p || p.file == null || !Number.isFinite(p.start)) return null;
	return {
		file: p.file,
		start: p.start,
		end: Number.isFinite(p.end) ? p.end : p.start,
	};
}

function divergenceIndexForFile(tsToPos, fileKey) {
	const index = new Map();
	for (const [ts, entries] of tsToPos) {
		const positions = entries
			.filter((e) => e.file === fileKey)
			.map((e) => e.pos);
		if (positions.length) index.set(ts, positions);
	}
	return index;
}

function divergenceFinalPos(charTs, index, i) {
	const positions = index.get(charTs[i]);
	if (!positions) return null;
	let k = 0;
	for (let j = 0; j < i; j++) if (charTs[j] === charTs[i]) k++;
	return positions[k] ?? null;
}

function divergenceShades(charTs, index, spots, max) {
	const out = new Array(charTs.length).fill(0);
	if (!spots || !max) return out;
	const used = new Map();
	for (let i = 0; i < charTs.length; i++) {
		const positions = index.get(charTs[i]);
		if (!positions) continue;
		const k = used.get(charTs[i]) || 0;
		used.set(charTs[i], k + 1);
		const pos = positions[k];
		if (pos === undefined) continue;
		out[i] = divergenceShade(spots.get(pos)?.students.length, max);
	}
	return out;
}

function divergenceSeekShades(
	perFile,
	tsToPos,
	micro,
	cumDelay,
	bins = DIVERGENCE_SEEK_BINS,
) {
	const missed = new Array(bins).fill(0);
	const typed = new Array(bins).fill(0);
	const total = cumDelay[micro.length];
	if (!total) return missed;
	for (const [ts, entries] of tsToPos) {
		let lo = 0;
		let hi = micro.length;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if ((micro[mid][2] || 0) <= ts) lo = mid + 1;
			else hi = mid;
		}
		const ms = cumDelay[Math.max(0, lo - 1)];
		const b = Math.min(bins - 1, Math.floor((ms / total) * bins));
		for (const { file, pos } of entries) {
			typed[b]++;
			missed[b] += perFile.get(file)?.get(pos)?.students.length || 0;
		}
	}
	const rate = missed.map((n, b) => (typed[b] ? n / typed[b] : 0));
	const max = Math.max(...rate);
	return rate.map((r) => divergenceShade(r, max));
}

if (typeof module !== "undefined" && module.exports) {
	module.exports = {
		divergenceFileKey,
		divergenceFinalPos,
		divergenceIndexForFile,
		divergenceSeekShades,
		divergenceShades,
		divergenceSpots,
		divergenceStudentAt,
		divergenceStudentDirs,
		divergenceTipRows,
	};
}
