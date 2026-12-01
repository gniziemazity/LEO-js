"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SRC_DIR = path.resolve(__dirname, "..", "src");

function node(tag) {
	const classes = new Set();
	const props = {};
	const n = {
		tag,
		children: [],
		textContent: "",
		dataset: {},
		style: {
			setProperty: (k, v) => (props[k] = v),
			removeProperty: (k) => delete props[k],
			getPropertyValue: (k) => props[k] || "",
		},
		classList: {
			add: (...c) => c.forEach((x) => classes.add(x)),
			remove: (...c) => c.forEach((x) => classes.delete(x)),
			toggle: (c, on) => {
				const want = on === undefined ? !classes.has(c) : !!on;
				if (want) classes.add(c);
				else classes.delete(c);
				return want;
			},
			contains: (c) => classes.has(c),
		},
		appendChild(child) {
			n.children.push(child);
			return child;
		},
		append(...kids) {
			for (const kid of kids)
				n.children.push(typeof kid === "string" ? { text: kid } : kid);
		},
		get text() {
			return n.children
				.map((c) => (c.tag ? c.textContent : c.text))
				.join("");
		},
		scrollHeight: 0,
		clientHeight: 0,
		scrollWidth: 0,
		clientWidth: 0,
	};
	Object.defineProperty(n, "className", {
		get: () => [...classes].join(" "),
		set: (v) => {
			classes.clear();
			String(v)
				.split(" ")
				.filter(Boolean)
				.forEach((c) => classes.add(c));
		},
	});
	Object.defineProperty(n, "innerHTML", {
		get: () => "",
		set: () => (n.children.length = 0),
	});
	return n;
}

function loadPage(file, ids, overrides = {}) {
	const html = fs.readFileSync(path.join(SRC_DIR, file), "utf-8");
	const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
	const src = scripts.at(-1)[1];
	const nodes = Object.fromEntries(ids.map((id) => [id, node("div")]));
	const frame = node("div");
	const ipc = {};
	const document = {
		getElementById: (id) => nodes[id] || null,
		createElement: node,
		querySelector: (sel) => (sel === ".neon-frame" ? frame : null),
		querySelectorAll: (sel) => {
			const [id, cls] = sel.split(" ");
			const parent = nodes[id.slice(1)];
			return parent
				? parent.children.filter(
						(c) => c.classList && c.classList.contains(cls.slice(1)),
					)
				: [];
		},
		body: { style: {} },
	};
	const electron = {
		ipcRenderer: {
			on: (channel, fn) => (ipc[channel] = fn),
			send() {},
			invoke: () => new Promise(() => {}),
		},
	};
	const globals = {
		require: () => electron,
		document,
		window: { addEventListener() {}, close() {} },
		initFloatWindow: () => ({ setPin() {}, unfade() {} }),
		initBackground() {},
		setBackgroundColor() {},
		getActiveShape: () => "rect",
		playEffectSetting() {},
		setTimeout() {},
		...overrides,
	};
	new Function(...Object.keys(globals), src)(...Object.values(globals));
	return {
		nodes,
		body: document.body,
		emit: (channel, data) => ipc[channel]({}, data),
	};
}

test("the question window marks the option being asked, and the bars replace the mark", () => {
	const page = loadPage("question-window.html", [
		"studentBanner",
		"questionText",
		"questionOptions",
		"questionEmoji",
		"dots",
	]);
	page.emit("set-question", {
		question: "Capital of France?",
		options: [
			{ label: "a)", text: "Paris" },
			{ label: "b)", text: "Rome" },
			{ label: "c)", text: "Oslo" },
		],
	});
	const list = page.nodes.questionOptions;
	const asking = () =>
		list.children.map((row) => row.classList.contains("asking"));

	page.emit("set-poll-round", 1);
	assert.ok(list.classList.contains("polling"), "the others fade");
	assert.deepEqual(asking(), [false, true, false]);

	page.emit("set-poll-round", 2);
	assert.deepEqual(asking(), [false, false, true]);

	page.emit("set-poll", [2, 1, 1]);
	assert.ok(!list.classList.contains("polling"));
	assert.deepEqual(asking(), [false, false, false]);
	assert.deepEqual(
		list.children.map((row) => row.style.getPropertyValue("--share")),
		["50%", "25%", "25%"],
	);

	page.emit("set-poll-round", 2);
	assert.ok(
		list.children.every((row) => !row.classList.contains("poll-row")),
		"Back to correct a round takes the stale bars away",
	);
	page.emit("set-poll-round", null);
	assert.ok(!list.classList.contains("polling"), "a closed poll asks nothing");
	assert.deepEqual(asking(), [false, false, false]);

	page.emit("set-poll-round", 1);
	page.emit("set-question", { question: "Next?", options: [] });
	assert.ok(
		!list.classList.contains("polling"),
		"a new question starts clean",
	);
});

test("a correct poll plays the answer effect over the bars, names nobody, and closes the window", () => {
	const effects = [];
	const timers = [];
	let closed = 0;
	const page = loadPage(
		"question-window.html",
		[
			"studentBanner",
			"questionText",
			"questionOptions",
			"questionEmoji",
			"dots",
		],
		{
			playEffectSetting: (effect) => effects.push(effect),
			setTimeout: (fn) => timers.push(fn),
			window: { addEventListener() {}, close: () => closed++ },
		},
	);
	page.emit("set-question", {
		question: "Capital of France?",
		options: [
			{ label: "a)", text: "Paris" },
			{ label: "b)", text: "Rome" },
		],
	});
	page.emit("set-poll", [3, 1]);
	page.emit("set-correct");
	assert.deepEqual(effects, ["fireworks"]);
	assert.equal(page.nodes.studentBanner.textContent, "", "no Answered by");
	assert.ok(
		page.nodes.questionOptions.children.every((row) =>
			row.classList.contains("poll-row"),
		),
		"the bars stay up while it plays",
	);
	timers.shift()();
	assert.equal(page.body.style.opacity, "0");
	timers.shift()();
	assert.equal(closed, 1);
});

test("the attendance window lists the present students by name only", () => {
	const page = loadPage("attendance-window.html", ["attendanceNames"]);
	page.emit("set-attendance", { names: ["Mo", "<b>Zoe</b>"] });
	const rows = page.nodes.attendanceNames.children;
	assert.deepEqual(
		rows.map((row) => row.textContent),
		["Mo", "<b>Zoe</b>"],
		"a name is text, never markup",
	);
	assert.ok(rows.every((row) => row.className === "attendance-entry"));

	page.emit("set-attendance", { names: ["Bo"] });
	assert.equal(rows.length, 1, "the list is replaced, not added to");
	page.emit("set-attendance", { names: [] });
	assert.equal(rows.length, 0, "nobody marked yet is an empty list");
});
