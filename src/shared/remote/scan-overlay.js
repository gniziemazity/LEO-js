const CARD_READER = "remote/card-reader-worker.js";
const SCAN_MAX_EDGE = 4096;
const SHOT_MAX_EDGE = 1280;
const READER_MISSING = "QR reader not loaded";
const SVG_NS = "http://www.w3.org/2000/svg";
const CARD_CORNERS = ["topLeft", "topRight", "bottomRight", "bottomLeft"];
let cardWorker = null;
let cardJobSeq = 0;
const cardJobs = new Map();
let cardQueue = Promise.resolve();
let photoSource = null;

function registerPhotoSource(source) {
	photoSource = source || null;
}

function dropCardReader() {
	if (cardWorker) cardWorker.terminate();
	cardWorker = null;
	for (const job of cardJobs.values()) job.reject(new Error(READER_MISSING));
	cardJobs.clear();
}

function cardReader() {
	if (cardWorker) return cardWorker;
	cardWorker = new Worker(CARD_READER);
	cardWorker.onmessage = ({ data }) => {
		const job = cardJobs.get(data.id);
		if (!job) return;
		cardJobs.delete(data.id);
		if (data.reads) job.resolve(data.reads);
		else if (data.missing) {
			job.reject(new Error(READER_MISSING));
			dropCardReader();
		} else job.reject(new Error(data.error));
	};
	cardWorker.onerror = (e) => {
		e.preventDefault();
		dropCardReader();
	};
	return cardWorker;
}

function warmCardReader() {
	try {
		cardReader();
	} catch (e) {}
}

function drawScaled(bitmap, maxEdge, options) {
	const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.round(bitmap.width * scale);
	canvas.height = Math.round(bitmap.height * scale);
	const ctx = canvas.getContext("2d", options);
	ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	return ctx;
}

function askCardReader({ width, height, data }) {
	return new Promise((resolve, reject) => {
		const id = ++cardJobSeq;
		cardJobs.set(id, { resolve, reject });
		cardReader().postMessage({ id, width, height, pixels: data.buffer }, [
			data.buffer,
		]);
	});
}

function readCards(file, wanted) {
	const turn = cardQueue.then(async () => {
		if (!wanted()) return null;
		const bitmap = await createImageBitmap(file);
		const pixels = drawScaled(bitmap, SCAN_MAX_EDGE, {
			willReadFrequently: true,
		});
		bitmap.close();
		const { width, height } = pixels.canvas;
		const image = pixels.getImageData(0, 0, width, height);
		pixels.canvas.width = 0;
		return { width, reads: await askCardReader(image) };
	});
	cardQueue = turn.catch(() => {});
	return turn;
}

class CardScanOverlay extends RemoteOverlay {
	constructor(overlayId, parts) {
		super(overlayId);
		this.parts = parts;
		this.students = [];
		this.batch = 0;
		this.reading = 0;
		this.note = "";
		this.photoKind = "present";
	}

	hidesWhileIdle() {
		return false;
	}

	keepsInteractionBtns() {
		return false;
	}

	part(name) {
		return document.getElementById(this.parts[name]);
	}

	setStatus(text) {
		this.note = text;
		const status = this.part("status");
		if (!status) return;
		const reading = this.reading
			? `Reading ${this.reading} ${this.reading === 1 ? "photo" : "photos"}…`
			: "";
		const shown = [text, reading].filter(Boolean).join(" · ");
		status.textContent = shown;
		status.style.display = shown ? "" : "none";
	}

	photoLabel() {
		return "";
	}

	pickPhoto() {
		if (photoSource && photoSource.open(this) !== false) return;
		const input = this.part("input");
		if (!input) return;
		input.value = "";
		input.click();
	}

	cardOf(read) {
		const id = InteractionView.parseStudentId(read && read.text);
		return id !== null && this.students[id - 1] != null ? id : null;
	}

	markClass(read) {
		return this.cardOf(read) === null ? "scan-mark-other" : "scan-mark-card";
	}

	classIds() {
		return InteractionView.sortedStudentIndexes(this.students).map((idx) =>
			InteractionView.participantId(idx),
		);
	}

	openFullScreen() {
		if (touchpadActive) closeTouchpad();
		this.open("var(--clr-popup-bg)");
	}

	async readPhoto(file) {
		if (!file) return;
		const batch = this.batch;
		const wanted = () => batch === this.batch;
		this.reading++;
		this.setStatus(this.note);
		this.render();
		let shot = null;
		let found = null;
		let failure = "Could not read that photo.";
		try {
			shot = await this.addShot(file, wanted);
			if (shot) found = await readCards(file, wanted);
		} catch (e) {
			if (e.message === READER_MISSING)
				failure = "The QR reader could not be loaded.";
		}
		if (!wanted()) return;
		this.reading--;
		if (shot) shot.classList.remove("reading");
		if (!found) {
			this.setStatus(failure);
			this.render();
			return;
		}
		this.markReads(shot, found);
		this.setStatus("");
		this.applyReads(found.reads);
	}

	async addShot(file, wanted) {
		const bitmap = await createImageBitmap(file);
		if (!wanted()) {
			bitmap.close();
			return null;
		}
		const photo = drawScaled(bitmap, SHOT_MAX_EDGE).canvas;
		bitmap.close();
		photo.className = "scan-shot-photo";
		const shot = document.createElement("div");
		shot.className = "scan-shot reading";
		shot.appendChild(photo);
		const shots = this.part("shots");
		shots.insertBefore(shot, shots.firstChild);
		shots.scrollLeft = 0;
		return shot;
	}

	markReads(shot, { width, reads }) {
		const photo = shot.firstChild;
		const scale = photo.width / width;
		const marks = document.createElementNS(SVG_NS, "svg");
		marks.setAttribute("class", "scan-shot-marks");
		marks.setAttribute("viewBox", `0 0 ${photo.width} ${photo.height}`);
		marks.setAttribute("preserveAspectRatio", "none");
		for (const read of reads) {
			const points = CARD_CORNERS.map(
				(corner) =>
					`${read.position[corner].x * scale},${read.position[corner].y * scale}`,
			);
			const mark = document.createElementNS(SVG_NS, "polygon");
			mark.setAttribute("class", `scan-mark ${this.markClass(read)}`);
			mark.setAttribute("points", points.join(" "));
			marks.appendChild(mark);
		}
		shot.appendChild(marks);
	}

	closeUI() {
		if (photoSource && photoSource.close) photoSource.close(this);
		this.clearPhoto();
		this.close();
	}

	clearPhoto() {
		this.batch++;
		this.reading = 0;
		const shots = this.part("shots");
		if (shots) {
			for (const shot of shots.children) {
				if (shot.firstChild) shot.firstChild.width = 0;
			}
			shots.innerHTML = "";
		}
		const input = this.part("input");
		if (input) input.value = "";
		this.setStatus("");
	}
}

class ScanOverlay extends CardScanOverlay {
	constructor() {
		super("scanOverlay", {
			shots: "scShots",
			input: "scInput",
			status: "scStatus",
		});
		this.selected = new Set();
		this.photoRead = false;
		this.sentKey = "";
	}

	photoLabel() {
		return this.photoKind === "absent" ? "Absent" : "Present";
	}

	syncButton() {
		const btn = document.getElementById("attendanceBtn");
		if (!btn) return;
		const total = InteractionView.studentCount(currentStudents);
		btn.disabled = !total;
		const count = document.getElementById("attendanceCount");
		if (count)
			count.textContent = currentPresent
				? `${currentPresent.length}/${total}`
				: "";
	}

	show(students, present) {
		this.students = students || [];
		this.selected = new Set(present || []);
		this.sentKey = this.idsKey();
		this.photoKind = "present";
		this.photoRead = false;
		this.clearPhoto();
		this.render();
		this.openFullScreen();
		this.showKeys(true);
		sendMessage("show-attendance", {});
		warmCardReader();
	}

	showKeys(visible) {
		const keys = document.getElementById("scanKeys");
		if (keys) keys.classList.toggle("visible", visible);
	}

	render() {
		const grid = document.getElementById("scGrid");
		grid.innerHTML = "";
		for (const id of this.classIds()) {
			const btn = this.makeStudentBtn(this.students[id - 1], () =>
				this.toggle(id),
			);
			btn.classList.toggle("scan-present", this.selected.has(id));
			grid.appendChild(btn);
		}
		const label = document.getElementById("scanModeLabel");
		if (label) label.textContent = this.photoLabel();
		const reset = document.getElementById("scReset");
		if (reset) reset.disabled = this.selected.size === 0;
	}

	idsKey() {
		return [...this.selected].sort((a, b) => a - b).join(",");
	}

	resync(present) {
		if (!this.isOpen()) return;
		sendMessage("show-attendance", {});
		this.sentKey = [...(present || [])].sort((a, b) => a - b).join(",");
		this.changed();
	}

	toggleMode() {
		this.photoKind = this.photoKind === "absent" ? "present" : "absent";
		if (this.photoRead) {
			this.selected = new Set(
				this.classIds().filter((id) => !this.selected.has(id)),
			);
		}
		this.changed();
	}

	changed() {
		this.render();
		const key = this.idsKey();
		if (key === this.sentKey) return;
		this.sentKey = key;
		const ids = [...this.selected].sort((a, b) => a - b);
		sendMessage("set-present", { ids });
	}

	toggle(id) {
		if (this.selected.has(id)) this.selected.delete(id);
		else this.selected.add(id);
		this.changed();
	}

	applyReads(reads) {
		const ids = reads
			.map((read) => this.cardOf(read))
			.filter((id) => id !== null);
		if (this.photoKind === "absent") {
			if (!this.photoRead) this.selected = new Set(this.classIds());
			for (const id of ids) this.selected.delete(id);
		} else {
			for (const id of ids) this.selected.add(id);
		}
		this.photoRead = true;
		this.changed();
	}

	closeUI() {
		const open = this.isOpen();
		this.showKeys(false);
		if (open) sendMessage("hide-attendance", {});
		super.closeUI();
	}

	reset() {
		this.selected = new Set();
		this.photoRead = false;
		this.sentKey = "";
		this.render();
		sendMessage("set-present", { ids: null });
	}
}
