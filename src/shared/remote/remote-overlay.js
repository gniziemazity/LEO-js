const remoteOverlays = [];

function activeRemoteOverlay() {
	return remoteOverlays.find((overlay) => overlay.isOpen()) || null;
}

function syncOverlayChrome() {
	const open = !!activeRemoteOverlay();
	const btn = document.getElementById("overlayCloseBtn");
	if (btn) btn.style.display = open ? "" : "none";
}

function closeActiveOverlay() {
	const overlay = activeRemoteOverlay();
	if (overlay) overlay.chromeClose();
}

function syncOverlaysToAutoTyping(active) {
	for (const overlay of remoteOverlays) {
		if (!overlay.hidesWhileIdle()) continue;
		if (!active && overlay.isOpen()) overlay.open();
		else if (active && overlay.held) overlay.open();
	}
}

function activePadOverlay() {
	return (
		remoteOverlays.find(
			(overlay) =>
				overlay.isOpen() && overlay.el.classList.contains("overlay-pad-ok"),
		) || null
	);
}

class RemoteOverlay {
	constructor(overlayId, confirmMessage = null) {
		this.overlayId = overlayId;
		this.confirmMessage = confirmMessage;
		this.held = false;
		remoteOverlays.push(this);
	}

	hidesWhileIdle() {
		return true;
	}

	get el() {
		return document.getElementById(this.overlayId);
	}

	isOpen() {
		const el = this.el;
		return !!el && el.classList.contains("active");
	}

	chromeClose() {
		if (this.confirmMessage) this.confirm();
		else this.closeUI();
	}

	confirm() {
		if (this.confirmMessage) sendMessage(this.confirmMessage, {});
		this.closeUI();
	}

	closeUI() {
		this.close();
	}

	swapActions(altId, okId, useAlt) {
		const alt = document.getElementById(altId);
		if (alt) alt.style.display = useAlt ? "" : "none";
		const ok = document.getElementById(okId);
		if (ok) ok.style.display = useAlt ? "none" : "";
	}

	autoPilotPad() {
		return null;
	}

	keepsInteractionBtns() {
		const overlay = this.el;
		return !!overlay && overlay.classList.contains("overlay-pad-ok");
	}

	setPadCovered(covered) {
		const overlay = this.el;
		if (overlay) overlay.classList.toggle("pad-lifted", !!covered);
	}

	open(bg) {
		const overlay = this.el;
		if (!overlay) return;
		if (bg) overlay.style.background = bg;
		this.held = this.hidesWhileIdle() && !autoTypingActive;
		if (this.held) {
			this._hide();
			return;
		}
		overlay.classList.add("active");
		if (!this.keepsInteractionBtns()) setInteractionBtnsVisible(false);
		syncOverlayChrome();
		syncKeyInputGate();
	}

	close() {
		this.held = false;
		this._hide();
	}

	_hide() {
		const overlay = this.el;
		if (overlay) overlay.classList.remove("active", "pad-lifted");
		setInteractionBtnsVisible(true);
		syncOverlayChrome();
		syncKeyInputGate();
	}

	makeStudentBtn(label, onClick, cssText) {
		const btn = document.createElement("button");
		btn.className = "popup-student-btn";
		if (cssText) btn.style.cssText = cssText;
		btn.textContent = label;
		btn.onclick = onClick;
		return btn;
	}

	makeActionBtn(label, onClick) {
		const btn = this.makeStudentBtn(label, onClick);
		btn.classList.add("popup-action-btn");
		return btn;
	}

	fillStudentGrid(
		grid,
		students,
		makeOnClick,
		indexes = InteractionView.presentIndexes(students, currentPresent),
	) {
		grid.innerHTML = "";
		for (const idx of indexes) {
			const name = students[idx];
			grid.appendChild(this.makeStudentBtn(name, makeOnClick(idx, name)));
		}
	}

	fillAnswerGrid(grid, students, onAnswer, onRandomize) {
		this.fillStudentGrid(grid, students, (idx) => () => onAnswer(idx));
		const firstBtn = InteractionView.studentCount(students)
			? this.makeActionBtn("🎲", onRandomize)
			: this.makeStudentBtn(InteractionView.STUDENT_LABEL, () =>
					onAnswer(InteractionView.SOMEONE),
				);
		grid.insertBefore(firstBtn, grid.firstChild);
		grid.appendChild(
			this.makeStudentBtn(teacherName, () =>
				onAnswer(InteractionView.TEACHER_ASKER),
			),
		);
	}

	markPicked(grid, name) {
		if (!grid) return;
		const buttons = grid.querySelectorAll(
			".popup-student-btn:not(.popup-action-btn)",
		);
		buttons.forEach((b) => b.classList.remove("popup-student-btn-picked"));
		const btn = [...buttons].find((b) => b.textContent === name);
		if (!btn) return;
		btn.classList.add("popup-student-btn-picked");
		btn.scrollIntoView({ behavior: "smooth", block: "center" });
	}
}
