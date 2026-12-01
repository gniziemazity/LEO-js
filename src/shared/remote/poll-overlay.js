class PollOverlay extends CardScanOverlay {
	constructor() {
		super("pollOverlay", {
			shots: "plShots",
			input: "plInput",
			status: "plStatus",
		});
		this.question = "";
		this.present = null;
		this.options = [];
		this.answers = new Map();
		this.round = 0;
		this.results = false;
		this.onDone = null;
	}

	show(question, options, onDone) {
		this.question = question || "";
		this.options = (options || []).map((o) => ({
			label: String(o.label),
			text: String(o.text || ""),
		}));
		this.students = currentStudents;
		this.present = currentPresent;
		this.answers = new Map();
		this.results = false;
		this.onDone = onDone || null;
		this.goToRound(0);
		this.openFullScreen();
		warmCardReader();
	}

	goToRound(round) {
		this.round = round;
		this.clearPhoto();
		this.render();
		this.sendRound(round);
	}

	get last() {
		return this.options.length - 1;
	}

	photoLabel() {
		return this.options[this.round].label;
	}

	sendRound(index) {
		sendMessage("poll-round", { index });
	}

	shownIds() {
		const shown = new Set(
			InteractionView.presentIndexes(this.students, this.present).map(
				(idx) => InteractionView.participantId(idx),
			),
		);
		return this.classIds().filter(
			(id) => shown.has(id) || this.answers.has(id),
		);
	}

	render() {
		const title = this.results ? "Results" : "Poll";
		document.getElementById("plTitle").textContent = this.question
			? `${title}: ${this.question}`
			: title;
		const modal = document.getElementById("plModal");
		if (modal) modal.classList.toggle("poll-results", this.results);
		const grid = document.getElementById("plGrid");
		grid.innerHTML = "";
		grid.style.display = this.results ? "none" : "";
		const chips = this.results ? [] : this.shownIds();
		for (const id of chips) {
			const answer = this.answers.get(id);
			const name = this.students[id - 1];
			const btn = this.makeStudentBtn(
				answer === undefined
					? name
					: `${name} · ${this.options[answer].label}`,
				() => this.toggle(id),
			);
			const now = answer === this.round;
			btn.classList.toggle("scan-present", now);
			btn.classList.toggle("poll-answered", answer !== undefined && !now);
			grid.appendChild(btn);
		}
		const photo = document.getElementById("plPhoto");
		if (photo) {
			photo.textContent = `📷 ${this.photoLabel()}`;
			photo.style.display = this.results ? "none" : "";
		}
		const back = document.getElementById("plBack");
		if (back) {
			back.style.display = this.results || this.round > 0 ? "" : "none";
			back.disabled = this.reading > 0;
		}
		const next = document.getElementById("plNext");
		if (next) {
			next.textContent = this.round < this.last ? "Next" : "Results";
			next.disabled = this.reading > 0;
			next.style.display = this.results ? "none" : "";
		}
		for (const id of ["plCorrect", "plIncorrect"]) {
			const btn = document.getElementById(id);
			if (btn) btn.style.display = this.results ? "" : "none";
		}
	}

	toggle(id) {
		if (this.answers.get(id) === this.round) this.answers.delete(id);
		else this.answers.set(id, this.round);
		this.render();
	}

	markClass(read) {
		const id = this.cardOf(read);
		if (id === null) return "scan-mark-other";
		const answer = this.answers.get(id);
		return answer === undefined || answer === this.round
			? "scan-mark-card"
			: "scan-mark-kept";
	}

	applyReads(reads) {
		for (const read of reads) {
			const id = this.cardOf(read);
			if (id !== null && !this.answers.has(id))
				this.answers.set(id, this.round);
		}
		this.render();
	}

	next() {
		if (this.reading || this.results) return;
		if (this.round < this.last) this.goToRound(this.round + 1);
		else this.showResults();
	}

	back() {
		if (this.reading) return;
		if (this.results) {
			this.results = false;
			this.render();
			this.sendRound(this.round);
			return;
		}
		if (this.round > 0) this.goToRound(this.round - 1);
	}

	showResults() {
		sendMessage("poll-result", {
			question: this.question,
			options: this.options,
			answers: [...this.answers].sort((a, b) => a[0] - b[0]),
		});
		this.results = true;
		this.clearPhoto();
		this.render();
	}

	verdict(correct) {
		if (!this.results) return;
		sendMessage("poll-closed", { correct: correct === true });
		const done = this.onDone;
		this.closeUI();
		if (done) done();
	}

	closeUI() {
		if (this.isOpen() && !this.results) this.sendRound(null);
		this.results = false;
		this.onDone = null;
		super.closeUI();
	}
}
