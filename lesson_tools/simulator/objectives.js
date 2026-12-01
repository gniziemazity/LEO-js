"use strict";

class ObjectivesPanel {
	constructor() {
		this.elRight = document.getElementById("vis-right");
		this.el = document.getElementById("vis-objectives");
		this.elPreview = this.el.querySelector(".sp-preview");
		this._loadId = 0;
		installCollapse({
			host: this.elRight,
			className: "objectives-collapsed",
			toggleEl: this.el.querySelector(".sp-head"),
			glyphEl: this.el.querySelector(".pane-collapse"),
			storageKey: "sim-objectives-collapsed",
			what: "the project objectives",
		});
		installDragDivider({
			dividerEl: document.getElementById("vis-objectives-divider"),
			targetEl: document.getElementById("vis-right-main"),
			containerEl: this.elRight,
			axis: "y",
			persistKey: "sim-objectives-pct",
			minPct: 30,
			maxPct: 90,
		});
	}

	async load(fileMap) {
		const id = ++this._loadId;
		this._show(false);
		const file = fileMap ? findInstructionsFile(fileMap) : null;
		if (!file) return;
		const html = await readFileText(file);
		if (id !== this._loadId) return;
		const base = file.url
			? new URL(".", new URL(file.url, location.href)).href
			: "";
		this.elPreview.srcdoc = previewBaseTarget(instructionsDoc(html, base));
		this._show(true);
	}

	_show(on) {
		this.el.hidden = !on;
		this.elRight.classList.toggle("has-objectives", on);
	}
}
