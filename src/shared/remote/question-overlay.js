class QuestionOverlay extends RemoteOverlay {
	constructor() {
		super("questionOverlay");
	}

	keepsInteractionBtns() {
		return false;
	}

	show(question, students, bgColor, options) {
		this.question = question;
		document.getElementById("qText").textContent = question;

		const grid = document.getElementById("qGrid");
		const showBtn = document.getElementById("qShowBtn");
		grid.innerHTML = "";
		grid.style.display = "none";
		if (showBtn) showBtn.style.display = "block";
		this.options = options && options.length >= 2 ? options : null;

		const list = students && students.length ? students : null;
		this.students = list;

		if (list && this.options) {
			grid.appendChild(
				this.makeActionBtn("📷", () =>
					openPoll(this.question, this.options, () => this.close()),
				),
			);
		} else {
			this.fillAnswerGrid(
				grid,
				list || [],
				(idx) => this.studentAnswered(idx),
				list
					? this.makeActionBtn("🎲", () => this.randomize())
					: this.makeStudentBtn(
							InteractionView.ANSWERED_LABEL,
							() => this.studentAnswered(null),
							"width:100%;margin-bottom:4px",
						),
			);
		}

		this.open(bgColor ? bgColor : "var(--clr-question-bg)");
	}

	showToTeacher(animate) {
		sendMessage("show-question", { animate: animate !== false });
		this.reveal();
	}

	reveal() {
		const showBtn = document.getElementById("qShowBtn");
		if (showBtn) showBtn.style.display = "none";
		document.getElementById("qGrid").style.display = "flex";
		syncTouchpadToolbar();
	}

	chromeClose() {
		this.dismiss();
	}

	randomize() {
		if (!this.students || !this.students.length) return;
		sendMessage("question-randomize", {});
	}

	showRandomResult(index, name) {
		this.markPicked(document.getElementById("qGrid"), name);
	}

	studentAnswered(idx) {
		sendMessage("student-answered", {
			studentName: InteractionView.answererId(idx),
		});
		this.close();
	}

	dismiss() {
		sendMessage("dismiss-question", {});
		this.closeUI();
	}
}
