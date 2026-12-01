"use strict";

const DIVERGENCE_NO_DATA =
	"Student Divergence needs student data from a course";
const DIVERGENCE_NOT_TYPED = "∅";
const DIVERGENCE_CODE_WINDOW = "leo-differentiator";
const DIVERGENCE_MARKS_KEY = "sim-divergence-marks";
const HIGHLIGHT_KEY = "sim-highlight";

class DivergenceView {
	constructor(vis) {
		this.vis = vis;
		this.elView = document.getElementById("sel-highlight");
		this.elViewDivergence = this.elView.querySelector('[value="divergence"]');
		this.elMarks = document.getElementById("divergence-marks");
		this.elEditor = document.getElementById("vis-editor");
		this._tip = new Tooltip({
			createId: "tooltip",
			className: "leo-tip",
			offset: { x: 16, y: 16 },
		});
		this._course = parseToolParams();
		this._pinned = false;
		this._hoverSpot = null;
		this._loadId = 0;
		this._available = new Set();
		this._wanted = lsGet(HIGHLIGHT_KEY) || "syntax";
		const urlView = new URLSearchParams(location.search).get("divergence");
		if (/^(1|true)$/.test(urlView)) this._wanted = "divergence";
		else if (/^(0|false)$/.test(urlView)) this._wanted = "syntax";
		this._clear();
		this.elView.addEventListener("change", () => {
			this._wanted = this.elView.value;
			lsSet(HIGHLIGHT_KEY, this._wanted);
			this.sync();
			vis._renderEditors();
		});
		this.elEditor.addEventListener("click", (e) => this._onEditorClick(e));
		document.addEventListener("mousedown", (e) => {
			if (!this._pinned) return;
			if (this._tip._el?.contains(e.target)) return;
			if (this.elEditor.contains(e.target)) return;
			this.unpin();
		});
		document.addEventListener("keydown", (e) => {
			if (e.key === "Escape" && this._pinned) this.unpin();
		});
		window.addEventListener("blur", () =>
			setTimeout(() => {
				if (this._pinned && document.activeElement?.tagName === "IFRAME")
					this.unpin();
			}),
		);
		document.addEventListener("click", (e) => {
			const name = e.target.closest?.("#tooltip [data-student-id]");
			if (name) this._openStudent(name.dataset.studentId);
		});
		document.addEventListener("mouseover", (e) => {
			const row = e.target.closest?.("#tooltip.pinned [data-student-row]");
			if (row) this._peekStudent(row.dataset.studentRow, row);
			else if (!e.target.closest?.("#tooltip.pinned")) this._hidePeek();
		});
	}

	_clear() {
		this._texts = new Map();
		this.students = [];
		this.spots = null;
		this.seekShades = null;
		this.replay = null;
		this.mode = null;
		this._index = new Map();
		this._hoverSpot = null;
		this.unpin();
	}

	on() {
		return this.elView.value === "divergence" && !!this.spots;
	}

	async load(fileMap, events, lessonFile, basis) {
		const id = ++this._loadId;
		this._clear();
		this._available = new Set();
		this.elMarks.innerHTML = "";
		this._setTitle(DIVERGENCE_NO_DATA);
		const dirs = fileMap ? divergenceStudentDirs(fileMap.keys()) : [];
		if (!dirs.length || !events || !events.length) return;
		const available = await this._availableMarks(fileMap, dirs);
		if (id !== this._loadId || !available.size) return;
		this._available = available;
		this._fileMap = fileMap;
		this._dirs = dirs;
		this.replay = headlessReplay(events, lessonFile || null);
		const first =
			[basis, lsGet(DIVERGENCE_MARKS_KEY), ...DIFF_MARKS_PRIORITY].find((m) =>
				available.has(m),
			) || [...available][0];
		renderBasisSelect(
			this.elMarks,
			available,
			first,
			(mode) => {
				lsSet(DIVERGENCE_MARKS_KEY, mode);
				this._loadMarks(mode);
			},
		);
		await this._loadMarks(first);
	}

	async _availableMarks(fileMap, dirs) {
		const modes = REMARKS_BASES.map((b) => b.key);
		const found = await Promise.all(
			modes.map(async (mode) => {
				for (const dir of dirs)
					if (await hasDiffMarks(fileMap, dir, mode)) return true;
				return false;
			}),
		);
		return new Set(modes.filter((_, i) => found[i]));
	}

	_setTitle(title) {
		this.elView.title = title;
		this.sync();
	}

	async _loadMarks(mode) {
		const id = ++this._loadId;
		const dirs = this._dirs;
		const results = await Promise.all(
			dirs.map((d) => fetchDiffMarks(this._fileMap, d, mode)),
		);
		if (id !== this._loadId) return;
		const loaded = dirs
			.map((dir, i) => results[i] && { dir, marks: results[i] })
			.filter(Boolean);
		const label = REMARKS_BASES.find((b) => b.key === mode)?.label || mode;
		this.unpin();
		this.mode = mode;
		if (!loaded.length) {
			this.spots = null;
			this.seekShades = null;
			this._setTitle(`No student has ${label} marks`);
			this.vis._renderEditors();
			return;
		}
		const marks = loaded.map((s) => s.marks);
		this.spots = divergenceSpots(marks);
		this.students = loaded.map((s, i) => {
			const id = s.dir.split("/")[1];
			const name = this.vis._lookupStudentName(id);
			return {
				id,
				dir: s.dir,
				name: name === id ? "" : name,
				missing: this.spots.missing[i],
			};
		});
		this.seekShades = divergenceSeekShades(
			this.spots.perFile,
			this.replay.tsToPos,
			this.vis.micro,
			this.vis._microCumDelay,
		);
		this._setTitle(
			`Student Divergence shades the code and the seek bar by how many of ${loaded.length} students miss it (${label} marks)`,
		);
		this.vis._renderEditors();
	}

	sync() {
		const can = this._available.size > 0;
		this.elViewDivergence.disabled = !can;
		this.elView.value =
			can && this._wanted === "divergence" ? "divergence" : "syntax";
		this.elMarks.hidden = this.elView.value !== "divergence";
		const on = this.on();
		this.elEditor.classList.toggle("divergence-on", on);
		this.vis._seekbar.renderDivergence(on ? this.seekShades : null);
		if (!on) this.unpin();
	}

	_indexFor(fileKey) {
		let index = this._index.get(fileKey);
		if (!index && this.replay) {
			index = divergenceIndexForFile(this.replay.tsToPos, fileKey);
			this._index.set(fileKey, index);
		}
		return index;
	}

	shades(textState, fileKey) {
		if (!this.on()) return null;
		const spots = this.spots.perFile.get(fileKey);
		if (!spots) return null;
		return divergenceShades(
			textState.charTs,
			this._indexFor(fileKey),
			spots,
			this.spots.max,
		);
	}

	hover(e, textState, idx, fileKey) {
		const spots = fileKey && this.spots.perFile.get(fileKey);
		const pos =
			spots && idx != null
				? divergenceFinalPos(textState.charTs, this._indexFor(fileKey), idx)
				: null;
		const spot = pos == null ? null : spots.get(pos);
		this._hoverSpot = spot;
		if (this._pinned) return true;
		if (!spot) return this.hideTip();
		if (spot === this._tipSpot) {
			this._tip.move(e);
			return true;
		}
		this._showSpot(spot, e);
		return true;
	}

	_showSpot(spot, e) {
		this._tipSpot = spot;
		this._tip.show(e, this._tipHtml(spot), { html: true });
		const el = this._tip._el;
		el.style.display = "flex";
		el.style.flexDirection = "column";
		el.style.overflowY = "hidden";
		el.style.maxWidth = "50vw";
		this._tip.move(e);
	}

	_onEditorClick(e) {
		if (!this.on()) return;
		const spot = this._hoverSpot;
		if (!spot || (this._pinned && spot === this._tipSpot)) {
			this.unpin();
			return;
		}
		this._showSpot(spot, e);
		this._pinned = true;
		this._tip._el.classList.add("pinned");
	}

	_openStudent(id) {
		const { lesson, group } = this._course;
		if (!lesson || !id) return;
		window.open(
			buildToolUrl("differentiator.html", {
				lesson,
				group,
				id,
				mode: this.mode,
			}),
			DIVERGENCE_CODE_WINDOW,
		);
	}

	_tipHtml(spot) {
		const rows = divergenceTipRows(spot, this.students);
		const idWidth = Math.max(...rows.map((r) => r.id.length));
		const grid = rows
			.map((r) => {
				const id = escHtml(r.id.padStart(idWidth, " "));
				const typed =
					r.typed == null
						? `<span class="tt-mark-missing">${DIVERGENCE_NOT_TYPED}</span>`
						: `<span class="tt-mark-extra">${escHtml(r.typed)}</span>`;
				const who = r.name ? `${id}: ${escHtml(r.name)}` : id;
				const open = this._course.lesson
					? ` data-student-id="${escAttr(r.id)}" title="Open ${escAttr(r.name || r.id)}'s code"`
					: "";
				const row = ` data-student-row="${escAttr(r.id)}"`;
				return (
					`<div${row}><span class="tt-student"${open}>${who}</span></div>` +
					`<div class="tt-langcell"></div>` +
					`<div class="tt-tokens"${row}>${typed}</div>`
				);
			})
			.join("");
		return _wrapBarTooltip(
			`${rows.length} / ${this.students.length} students`,
			`<div class="tt-grid">${grid}</div>`,
		);
	}

	async _peekStudent(id, row) {
		const spot = this._tipSpot;
		const who = this.students.findIndex((s) => s.id === id);
		const k = spot && who >= 0 ? spot.students.indexOf(who) : -1;
		const at = k < 0 ? null : divergenceStudentAt(spot.marks[k]);
		if (!at) return this._hidePeek();
		const key = `${id}|${at.file}|${at.start}`;
		if (key === this._peekKey) return;
		this._peekKey = key;
		const student = this.students[who];
		const text = await this._studentText(student.dir, at.file);
		if (this._peekKey !== key || !this._pinned) return;
		if (text == null) return this._hidePeek();
		this._showPeek(student, at, text, row);
	}

	_studentText(dir, file) {
		const path = dir + file;
		if (!this._texts.has(path)) {
			const entry =
				this._fileMap?.get(path) || this._fileMap?.get(path.toLowerCase());
			this._texts.set(
				path,
				entry
					? readFileText(entry)
							.then((t) => t.replace(/\r\n/g, "\n"))
							.catch(() => null)
					: Promise.resolve(null),
			);
		}
		return this._texts.get(path);
	}

	_peekEl() {
		let el = document.getElementById("divergence-peek");
		if (!el) {
			el = document.createElement("div");
			el.id = "divergence-peek";
			el.className = "leo-tip";
			document.body.appendChild(el);
		}
		return el;
	}

	_showPeek(student, at, text, row) {
		const el = this._peekEl();
		const pos = Math.min(at.start, text.length);
		const shade = [];
		for (let i = at.start; i < at.end; i++) shade[i] = 50;
		const html = renderEditorHtml(
			{ text, cursor: pos },
			false,
			langShortId(at.file, null) || "html",
			shade,
		);
		const who = student.name ? `${student.id}: ${student.name}` : student.id;
		const line = text.slice(0, pos).split("\n").length;
		el.innerHTML =
			`<div class="peek-head">${escHtml(who)} · ${escHtml(at.file)}, line ${line}</div>` +
			`<pre>${html}</pre>`;
		el.style.display = "block";
		const pre = el.querySelector("pre");
		const mark = pre.querySelector('span[style*="color-mix"]');
		if (mark) {
			pre.scrollTop = Math.max(0, mark.offsetTop - pre.clientHeight / 2);
			pre.scrollLeft = Math.max(0, mark.offsetLeft - pre.clientWidth / 3);
		}
		const tip = this._tip._el.getBoundingClientRect();
		const w = el.offsetWidth;
		const h = el.offsetHeight;
		const left =
			tip.right + 8 + w <= window.innerWidth - 8
				? tip.right + 8
				: Math.max(8, tip.left - 8 - w);
		const top = Math.min(
			Math.max(8, row.getBoundingClientRect().top - h / 2),
			window.innerHeight - h - 8,
		);
		el.style.left = `${left}px`;
		el.style.top = `${top}px`;
	}

	_hidePeek() {
		this._peekKey = null;
		const el = document.getElementById("divergence-peek");
		if (el) el.style.display = "none";
	}

	hideTip() {
		this._hidePeek();
		if (this._pinned) return false;
		this._tipSpot = null;
		this._tip.hide();
		return false;
	}

	unpin() {
		this._pinned = false;
		this._tip._el?.classList.remove("pinned");
		return this.hideTip();
	}
}
