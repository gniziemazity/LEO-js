"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function makeEl(tag) {
	const kids = [];
	const classes = new Set();
	const handlers = {};
	const el = {
		tag,
		dataset: {},
		style: {},
		children: kids,
		type: "",
		placeholder: "",
		value: "",
		classList: {
			add: (...cs) => cs.forEach((c) => classes.add(c)),
			remove: (c) => classes.delete(c),
			contains: (c) => classes.has(c),
		},
		appendChild(c) {
			kids.push(c);
			c.parent = el;
			return c;
		},
		remove() {
			if (el.parent) {
				const i = el.parent.children.indexOf(el);
				if (i >= 0) el.parent.children.splice(i, 1);
			}
		},
		addEventListener(type, fn) {
			(handlers[type] = handlers[type] || []).push(fn);
		},
		click() {
			(handlers.click || []).forEach((fn) => fn({}));
		},
	};
	Object.defineProperty(el, "className", {
		get: () => [...classes].join(" "),
		set: (v) => {
			classes.clear();
			String(v)
				.split(" ")
				.filter(Boolean)
				.forEach((c) => classes.add(c));
		},
	});
	Object.defineProperty(el, "textContent", {
		get: () => el._text || "",
		set: (v) => (el._text = v),
	});
	Object.defineProperty(el, "innerHTML", {
		get: () => "",
		set: () => {
			kids.length = 0;
		},
	});
	return el;
}

global.document = { createElement: makeEl, body: makeEl("body") };

const DeskPopup = require("../src/renderer/desk-popup");

function build() {
	const sent = [];
	const popup = new DeskPopup((type, args) => sent.push([type, ...args]));
	return { popup, sent };
}

function buttons(popup) {
	const out = [];
	const walk = (el) => {
		for (const c of el.children || []) {
			if (c.tag === "button") out.push(c);
			walk(c);
		}
	};
	walk(popup.el);
	return out;
}

const byLabel = (popup, label) =>
	buttons(popup).find((b) => b.textContent === label);

const SNIPPET = {
	lines: ["const a = 1;", "const b = 2;"],
	colored: null,
	arrowIdx: 1,
	anchorCol: 0,
	switchTo: "app.js",
};

test("the go-to card shows the excerpt and names the file to open", () => {
	const { popup, sent } = build();
	popup.showGoTo({ mode: "anchor", target: "⚓7⚓", excerpt: SNIPPET });

	assert.equal(popup.isOpen("go-to"), true);
	assert.equal(popup.el.children[0].textContent, "Go to (app.js):");
	const body = popup.el.children[1];
	assert.equal(body.children.length, 2, "one row per excerpt line");

	byLabel(popup, "OK").click();
	assert.deepEqual(sent, [["client-go-to-confirmed"]]);
	assert.equal(popup.isOpen(), false, "confirming closes the card");
});

test("a file go-to names the file above the code it lands in", () => {
	const { popup } = build();
	popup.showGoTo({
		mode: "file",
		target: "app.js",
		excerpt: { ...SNIPPET, switchTo: null },
	});
	assert.equal(popup.el.children[0].textContent, "Go to:");
	assert.equal(popup.el.children[1].textContent, "app.js");
	assert.equal(popup.el.children[2].children.length, 2);
	assert.equal(popup.el.children[3].className, "desk-popup-actions");
});

test("the note on what to say comes after where the go-to lands", () => {
	const order = (payload) => {
		const { popup } = build();
		popup.showGoTo({ ...payload, note: "now the handler" });
		return popup.el.children.map((c) =>
			/popup-note/.test(c.className) ? "note" : c.textContent || c.className,
		);
	};
	assert.deepEqual(
		order({
			mode: "file",
			target: "app.js",
			excerpt: { ...SNIPPET, switchTo: null },
		}),
		[
			"Go to:",
			"app.js",
			"excerpt-view desk-popup-body",
			"note",
			"desk-popup-actions",
		],
	);
	assert.deepEqual(
		order({ mode: "anchor", target: "⚓7⚓", excerpt: SNIPPET }),
		[
			"Go to (app.js):",
			"excerpt-view desk-popup-body",
			"note",
			"desk-popup-actions",
		],
	);
	assert.deepEqual(order({ mode: "dev", target: "DEV", excerpt: null }), [
		"Go to:",
		"Dev Tools",
		"note",
		"desk-popup-actions",
	]);
});

test("an anchor that cannot be found falls back to its name", () => {
	const { popup } = build();
	popup.showGoTo({
		mode: "anchor",
		target: "⚓9⚓",
		excerpt: { lines: [] },
	});
	assert.equal(popup.el.children.length, 3, "no empty code box is left");
	assert.equal(popup.el.children[1].textContent, "⚓9⚓");
});

test("a go-to that is not an anchor just names its target", () => {
	const { popup } = build();
	popup.showGoTo({ mode: "dev", target: "DEV", excerpt: null });
	assert.equal(popup.el.children[0].textContent, "Go to:");
	assert.equal(popup.el.children[1].textContent, "Dev Tools");
});

test("the snippet card points at the clipboard, with no Paste button", () => {
	const { popup, sent } = build();
	popup.showSnippet({ text: "const a = 1;\nconst b = 2;", colored: null });

	assert.equal(popup.el.children[1].children.length, 2);
	assert.equal(
		buttons(popup)
			.map((b) => b.textContent)
			.join(","),
		"OK",
		"the desk pastes with Ctrl+V; the button belongs to the phone",
	);
	byLabel(popup, "OK").click();
	assert.deepEqual(sent, [["client-snippet-confirmed"]]);
});

test("the note card shows the note and confirms it", () => {
	const { popup, sent } = build();
	popup.showNote({ text: "Mind the\nindentation" });
	assert.equal(popup.isOpen("note"), true);
	assert.equal(popup.el.children[0].textContent, "Note:");
	assert.equal(popup.el.children[1].textContent, "Mind the\nindentation");
	assert.match(
		popup.el.children[1].className,
		/popup-note/,
		"it wears the note colour the Settings theme sets",
	);
	byLabel(popup, "OK").click();
	assert.deepEqual(sent, [["client-note-confirmed"]]);
	assert.equal(popup.isOpen(), false);
});

test("the image and web cards name what is shown, under their own type", () => {
	for (const [type, title] of [
		["image", "Image:"],
		["web", "Web page:"],
	]) {
		const { popup, sent } = build();
		popup.showMedia({ type, name: "flex.webp" });
		assert.equal(popup.isOpen(type), true, "closeIf(type) must find it");
		assert.equal(popup.el.children[0].textContent, title);
		assert.equal(popup.el.children[1].textContent, "flex.webp");
		assert.deepEqual(
			buttons(popup).map((b) => b.textContent),
			["OK"],
			"the desk pins from the window's own 📌",
		);
		byLabel(popup, "OK").click();
		assert.deepEqual(sent, [["client-media-confirmed"]]);
	}
});

test("the snippet hint names the key that pastes and carries on", () => {
	const { popup } = build();
	const hint = () =>
		popup.el.children.find((c) => c.className === "desk-popup-hint")
			.textContent;
	popup.showSnippet({ text: "x", colored: null });
	assert.equal(hint(), "(Ctrl/⌘+V in your editor pastes it and carries on)");

	popup.setConfirmKey("CommandOrControl+Enter");
	popup.showSnippet({ text: "x", colored: null });
	assert.equal(
		hint(),
		"(Ctrl/⌘+V in your editor, or Ctrl/⌘+Enter, pastes it and carries on)",
	);

	popup.setConfirmKey("Alt+P");
	popup.showSnippet({ text: "x", colored: null });
	assert.match(hint(), /or Alt\+P, pastes/, "a rebound key is the one named");
});

test("the question card reveals the students only after Show", () => {
	const { popup, sent } = build();
	popup.showQuestion({
		question: "What is X?",
		options: null,
		students: ["Ada", "Linus"],
		bgColor: "#facaca",
	});

	const grid = popup.el.children[popup.el.children.length - 1];
	assert.equal(
		grid.style.display,
		"none",
		"hidden until the class has seen it",
	);

	byLabel(popup, "Show").click();
	assert.deepEqual(sent, [["client-show-question", true]]);
	assert.equal(grid.style.display, "");
	assert.equal(byLabel(popup, "Show"), undefined, "Show is spent");
	assert.ok(byLabel(popup, "🎲"), "a randomiser appears once students show");

	byLabel(popup, "Linus").click();
	assert.deepEqual(sent[1], ["client-student-answered", 2], "1-based id");
	assert.equal(popup.isOpen(), false);
});

test("a question with no students offers a plain Student", () => {
	const { popup, sent } = build();
	popup.showQuestion({ question: "q", options: null, students: [] });
	byLabel(popup, "Show").click();
	assert.equal(byLabel(popup, "🎲"), undefined, "nothing to randomise");
	byLabel(popup, "Student").click();
	assert.deepEqual(
		sent[1],
		["client-student-answered", -1],
		"someone answered: id -1, not null, which reads as nobody",
	);
});

test("dismissing a question closes the card and tells the host", () => {
	const { popup, sent } = build();
	popup.showQuestion({ question: "q", options: null, students: ["Ada"] });
	byLabel(popup, "✕").click();
	assert.deepEqual(sent, [["client-dismiss-question"]]);
	assert.equal(popup.isOpen(), false);
});

test("without a roster the teacher's question is asked, shown, and answered by someone", () => {
	const { popup, sent } = build();
	popup.showInteraction("student-question");
	assert.deepEqual(sent, [["client-interaction-overlay-shown"]]);
	assert.equal(
		findTag(popup, "select").parent.parent.style.display,
		"none",
		"only the teacher could have asked",
	);
	findTag(popup, "input").value = "why?";
	byLabel(popup, "Show").click();
	assert.deepEqual(sent[1].slice(0, 4), [
		"client-show-student-interaction",
		"student-question",
		0,
		"why?",
	]);
	assert.equal(byLabel(popup, "🎲"), undefined, "nobody to draw");
	assert.deepEqual(studentButtons(popup), ["Student", "Teacher"]);
	byLabel(popup, "Student").click();
	assert.equal(sent[2][0], "client-close-student-interaction");
	assert.equal(sent[2][6], -1, "someone answered");
});

test("without a roster helping goes straight to helping someone", () => {
	const { popup, sent } = build();
	popup.showInteraction("providing-help");
	assert.deepEqual(sent[0], ["client-interaction-overlay-shown"]);
	assert.deepEqual(sent[1].slice(0, 4), [
		"client-show-student-interaction",
		"providing-help",
		-1,
		null,
	]);
	assert.equal(popup.el.children[0].textContent, "🤝 Helping Someone");
	byLabel(popup, "Done").click();
	assert.equal(sent[2][0], "client-close-student-interaction");
	assert.equal(sent[2][2], -1);
	assert.equal(popup.isOpen(), false);
});

function findTag(popup, tag) {
	const walk = (el) => {
		for (const c of el.children || []) {
			if (c.tag === tag) return c;
			const hit = walk(c);
			if (hit) return hit;
		}
		return null;
	};
	return walk(popup.el);
}

const askerOptions = (popup) =>
	findTag(popup, "select").children.map((o) => o.textContent);

test("a question is asked by the teacher unless changed, and Show projects it", () => {
	const { popup, sent } = build();
	popup.setStudents(["Ada", "Linus"]);
	popup.showInteraction("student-question");

	assert.deepEqual(sent[0], ["client-interaction-overlay-shown"]);
	assert.equal(popup.el.children[0].textContent, "❓ Question");
	const select = findTag(popup, "select");
	assert.deepEqual(askerOptions(popup), ["Teacher", "Ada", "Linus"]);
	assert.ok(
		popup.el.children.indexOf(select.parent.parent) <
			popup.el.children.indexOf(findTag(popup, "input")),
		"Asked by comes before the question text",
	);
	findTag(popup, "input").value = "why does it crash?";

	byLabel(popup, "Show").click();
	const shown = sent[1];
	assert.equal(shown[0], "client-show-student-interaction");
	assert.equal(shown[1], "student-question");
	assert.equal(shown[2], 0, "left on its default, the teacher asked");
	assert.equal(shown[3], "why does it crash?");
	assert.equal(
		popup.el.children[0].textContent,
		"why does it crash?",
		"the teacher asked: shown like a planned question, no asker",
	);
	assert.equal(popup.el.style.background, "var(--clr-question-bg)");
	assert.ok(byLabel(popup, "🎲"), "the usual buttons");
	assert.deepEqual(
		studentButtons(popup),
		["Ada", "Linus", "Teacher"],
		"the teacher asked, and may end up answering it too",
	);

	byLabel(popup, "Linus").click();
	assert.equal(sent[2][0], "client-close-student-interaction");
	assert.equal(sent[2][6], 2, "answered by Linus, roster id 2");
	assert.equal(sent[3][0], "client-interaction-overlay-closed");
	assert.equal(popup.isOpen(), false);
});

test("helping someone has no question box and picks the teacher never", () => {
	const { popup, sent } = build();
	popup.setStudents(["Ada"]);
	popup.showInteraction("providing-help");
	assert.equal(popup.el.children[0].textContent, "🤝 Who needs help?");
	assert.equal(byLabel(popup, "Teacher"), undefined);
	byLabel(popup, "Ada").click();
	assert.equal(sent[1][3], null, "no question text for a help session");
	assert.equal(popup.el.children[0].textContent, "🤝 Helping Ada");
});

test("a student can be the one who asked, and the teacher can answer", () => {
	const { popup, sent } = build();
	popup.setStudents(["Ada", "Bo"]);
	popup.showInteraction("student-question");
	const select = findTag(popup, "select");
	assert.equal(
		popup.el.style.background,
		"var(--clr-question-bg)",
		"the form wears the planned colour while the teacher is the asker",
	);
	select.value = "1";
	select.onchange();
	assert.equal(popup.el.style.background, "", "and drops it for a student");
	byLabel(popup, "Show").click();

	assert.equal(sent[1][2], 2, "Bo is roster id 2");
	assert.match(popup.el.children[0].textContent, /^❓ Bo$/);
	assert.equal(
		popup.el.style.background,
		"",
		"a student's question keeps its own look",
	);
	assert.deepEqual(
		studentButtons(popup),
		["Ada", "Bo", "Teacher"],
		"the asker may end up answering their own question",
	);
	byLabel(popup, "Teacher").click();
	assert.equal(sent[2][6], 0, "the teacher is id 0");
});

test("✕ before Show logs nothing, ✕ after it logs an unanswered question", () => {
	const before = build();
	before.popup.setStudents(["Ada"]);
	before.popup.showInteraction("student-question");
	byLabel(before.popup, "✕").click();
	assert.deepEqual(before.sent.slice(1), [
		["client-interaction-overlay-closed"],
	]);
	assert.equal(before.popup.isOpen(), false);

	const after = build();
	after.popup.setStudents(["Ada"]);
	after.popup.showInteraction("student-question");
	byLabel(after.popup, "Show").click();
	byLabel(after.popup, "✕").click();
	assert.equal(after.sent[2][0], "client-close-student-interaction");
	assert.equal(after.sent[2][6], null, "nobody answered");
});

test("a planned question shows no asker row", () => {
	const { popup } = build();
	popup.setStudents(["Ada"]);
	popup.setTeacherName("Ms. Lee");
	popup.showQuestion({
		question: "What is X?",
		options: null,
		students: ["Ada"],
	});

	assert.equal(findTag(popup, "select"), null);
	assert.equal(popup.el.children[0].textContent, "What is X?");
});

test("closeIf only closes the popup it names", () => {
	const { popup } = build();
	popup.showGoTo({ mode: "anchor", target: "⚓7⚓", excerpt: SNIPPET });
	popup.closeIf("question");
	assert.equal(popup.isOpen("go-to"), true);
	popup.closeIf("go-to");
	assert.equal(popup.isOpen(), false);
});

test("the host ending a block closes the card without confirming it", () => {
	const { popup, sent } = build();
	popup.showSnippet({ text: "x", colored: null });
	popup.closeIf("snippet");
	assert.deepEqual(sent, [], "stepping past must not fire the confirm");
});

test("every action the card sends is on the main-process allowlist", () => {
	const popupSrc = fs.readFileSync(
		path.resolve(__dirname, "..", "src/renderer/desk-popup.js"),
		"utf-8",
	);
	const mainSrc = fs.readFileSync(
		path.resolve(__dirname, "..", "src/main/main.js"),
		"utf-8",
	);
	const allow = /const DESK_ACTIONS = new Set\(\[([\s\S]*?)\]\);/.exec(
		mainSrc,
	);
	assert.ok(allow, "the bridge must keep an allowlist");
	const allowed = new Set(
		[...allow[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]),
	);
	const used = new Set(
		[...popupSrc.matchAll(/_(?:send|act)\(\s*"([^"]+)"/g)].map((m) => m[1]),
	);
	assert.ok(used.size >= 8, `only found ${used.size} actions`);
	for (const type of used) {
		assert.ok(allowed.has(type), `${type} would be dropped by the bridge`);
	}
});

test("the card is as tall as what it holds; only the window caps it", () => {
	const css = fs.readFileSync(
		path.resolve(__dirname, "..", "src/shared/styles.css"),
		"utf-8",
	);
	const rule = css.match(/\n\.desk-popup \{([^}]*)\}/);
	assert.ok(rule, "the card has its rule");
	const cap = rule[1].match(/max-height:\s*([^;]+);/);
	assert.equal(
		cap && cap[1].trim(),
		"100vh",
		"a lower cap scrolls the whole card once a code excerpt or a roster fills it",
	);
});

test("every desk action is a message the server already knows", () => {
	const { CLIENT_MESSAGE_TYPES } = require("../src/main/websocket-server.js");
	const mainSrc = fs.readFileSync(
		path.resolve(__dirname, "..", "src/main/main.js"),
		"utf-8",
	);
	const block = /const DESK_ACTIONS = new Set\(\[([\s\S]*?)\]\);/.exec(
		mainSrc,
	);
	assert.ok(block, "DESK_ACTIONS must still be an explicit allowlist");
	const actions = [...block[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
	assert.ok(actions.length > 0);

	for (const action of actions) {
		assert.ok(
			action.startsWith("client-"),
			`${action} is not a client event name`,
		);
		assert.ok(
			CLIENT_MESSAGE_TYPES.has(action.slice("client-".length)),
			`${action} is on the desk allowlist but the server handles no such message`,
		);
	}
	assert.ok(
		actions.length < CLIENT_MESSAGE_TYPES.size,
		"the desk allowlist must stay narrower than the full message set",
	);
});

test("Type name arms the name and leaves the card open, with no OK beside it", () => {
	const { popup, sent } = build();
	popup.showGoTo({ mode: "file", target: "style.css", typeName: true });

	assert.equal(
		byLabel(popup, "OK"),
		undefined,
		"typing the last character is what confirms; an OK would let it be skipped",
	);

	byLabel(popup, "Type name").click();
	assert.deepEqual(sent, [["client-go-to-type-name"]]);
	assert.equal(
		popup.isOpen("go-to"),
		true,
		"the card has to stay up: the name is typed one key at a time",
	);
});

test("the card titles a file-creating go-to as such", () => {
	const creating = build().popup;
	creating.showGoTo({ mode: "file", target: "style.css", typeName: true });
	assert.equal(creating.el.children[0].textContent, "Create file:");

	const plain = build().popup;
	plain.showGoTo({ mode: "file", target: "style.css" });
	assert.equal(plain.el.children[0].textContent, "Go to:");
});

test("a file go-to without Type name is just an OK", () => {
	const { popup } = build();
	popup.showGoTo({ mode: "file", target: "style.css" });

	assert.equal(byLabel(popup, "Type name"), undefined);
	assert.ok(byLabel(popup, "OK"));

	const hints = [];
	const walk = (el) => {
		for (const c of el.children || []) {
			if (c.className === "desk-popup-hint") hints.push(c.textContent);
			walk(c);
		}
	};
	walk(popup.el);
	assert.deepEqual(hints, [], "the go-to card carries no hint");
});

test("a snippet with Paste switched off drops the Ctrl+V hint", () => {
	const withPaste = build().popup;
	withPaste.showSnippet({ text: "x", colored: null });
	const hintOf = (p) =>
		(p.el.children || []).find((c) => c.className === "desk-popup-hint");
	assert.ok(hintOf(withPaste), "the hint is the desk's stand-in for Paste");

	const noPaste = build().popup;
	noPaste.showSnippet({ text: "x", colored: null, paste: false });
	assert.equal(hintOf(noPaste), undefined);
});

test("the card shows the typed name as it advances", () => {
	const { popup } = build();
	popup.showGoTo({ mode: "file", target: "style.css" });

	popup.setGoToTyped({ target: "style.css", typed: 3 });
	const body = popup.el.children[1];
	assert.equal(
		body.children.map((c) => c.textContent).join(""),
		"style.css↩",
		"the return is shown as part of what gets typed",
	);
	assert.equal(body.children[3].className, "excerpt-anchor-cursor");
});

test("the question card reveals itself when the confirm key shows the question", () => {
	const { popup, sent } = build();
	popup.showQuestion({ question: "q", options: ["a"], students: ["Ada"] });
	popup.revealQuestion();
	assert.equal(byLabel(popup, "Show"), undefined, "Show is spent");
	assert.notEqual(
		byLabel(popup, "🎲"),
		undefined,
		"the students can be picked",
	);
	assert.deepEqual(
		sent,
		[],
		"main already showed it; the card must not ask again",
	);
	popup.revealQuestion();
	assert.equal(
		buttons(popup).filter((b) => b.textContent === "🎲").length,
		1,
		"a second reveal changes nothing",
	);
});

test("a reveal aimed at a card that is gone does nothing", () => {
	const { popup } = build();
	popup.showQuestion({ question: "q", options: null, students: ["Ada"] });
	popup.close();
	popup.revealQuestion();
	popup.showNote({ text: "hi" });
	popup.revealQuestion();
	assert.equal(byLabel(popup, "🎲"), undefined);
});

const studentButtons = (popup) =>
	buttons(popup)
		.filter((b) => b.className.includes("popup-student-btn"))
		.map((b) => b.textContent);

test("the asker list is the teacher, then the students alphabetically", () => {
	const { popup } = build();
	popup.setStudents(["Zoe", "ada", "Mo"]);
	popup.setTeacherName("Ms. Lee");
	popup.showInteraction("student-question");

	assert.deepEqual(askerOptions(popup), ["Ms. Lee", "ada", "Mo", "Zoe"]);
	findTag(popup, "select").value = "2";
	byLabel(popup, "Show").click();
	assert.deepEqual(
		studentButtons(popup),
		["ada", "Mo", "Zoe", "Ms. Lee"],
		"answers are sorted too, the asker kept and the teacher last",
	);
});

test("help (no question text box) still sorts, with no teacher entry", () => {
	const { popup } = build();
	popup.setStudents(["Zoe", "Ada", "Mo"]);
	popup.showInteraction("providing-help");

	assert.deepEqual(
		studentButtons(popup),
		["Ada", "Mo", "Zoe"],
		"providing-help never offers the teacher as a pick",
	);
});

test("picking a sorted student still reports the right roster index", () => {
	const { popup, sent } = build();
	popup.setStudents(["Zoe", "Ada", "Mo"]);
	popup.showInteraction("providing-help");

	byLabel(popup, "Mo").click();
	const [, interactionSent] = sent;
	assert.equal(interactionSent[0], "client-show-student-interaction");
	assert.equal(
		interactionSent[2],
		3,
		"Mo sits at raw index 2, so the 1-based roster id must be 3, " +
			"regardless of where it is drawn on screen",
	);
});

test("the question answer grid is sorted too", () => {
	const { popup } = build();
	popup.showQuestion({
		question: "q",
		options: null,
		students: ["Priya", "Ana", "Zed"],
	});
	assert.deepEqual(
		studentButtons(popup),
		["Ana", "Priya", "Zed", "Teacher"],
		"sorted, and the teacher can answer too, last",
	);
});

test("the teacher answering a planned question is id 0", () => {
	const { popup, sent } = build();
	popup.showQuestion({ question: "q", options: null, students: ["Ada"] });
	byLabel(popup, "Teacher").click();
	assert.deepEqual(sent.at(-1), ["client-student-answered", 0]);
});

test("the desk card offers only present students, and keeps their roster ids", () => {
	const { popup, sent } = build();
	popup.setStudents(["Zoe", "Ada", null, "Mo"]);
	popup.setPresent([1, 4]);
	popup.showQuestion({
		question: "q",
		options: null,
		students: ["Zoe", "Ada", null, "Mo"],
	});
	assert.deepEqual(studentButtons(popup), ["Mo", "Zoe", "Teacher"]);
	byLabel(popup, "Mo").click();
	assert.deepEqual(sent.at(-1), ["client-student-answered", 4]);

	popup.showInteraction("student-question");
	assert.deepEqual(askerOptions(popup), ["Teacher", "Mo", "Zoe"]);

	popup.setPresent(null);
	popup.showInteraction("providing-help");
	assert.deepEqual(studentButtons(popup), ["Ada", "Mo", "Zoe"]);
});

test("Ctrl+Enter presses Show on the improvised question's form, once", () => {
	const { popup, sent } = build();
	popup.setStudents(["Ada"]);
	popup.showInteraction("student-question");
	findTag(popup, "input").value = "why?";
	popup.askByKey();
	assert.deepEqual(sent[1].slice(0, 4), [
		"client-show-student-interaction",
		"student-question",
		0,
		"why?",
	]);
	popup.askByKey();
	assert.equal(sent.length, 2, "the answer buttons are up: nothing to show");
});

test("Ctrl+Enter does nothing while picking who needs help", () => {
	const { popup, sent } = build();
	popup.setStudents(["Ada"]);
	popup.showInteraction("providing-help");
	popup.askByKey();
	assert.deepEqual(sent, [["client-interaction-overlay-shown"]]);
});
