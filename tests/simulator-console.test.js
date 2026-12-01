const test = require("node:test");
const assert = require("node:assert/strict");

const {
	addConsoleLine,
	consolePreviewSrcdoc,
	leoConsoleHook,
	withHeadScript,
} = require("../lesson_tools/simulator/simulator.js");

function fakeWindow() {
	const posted = [];
	const listeners = {};
	const calls = [];
	const win = {
		parent: { postMessage: (msg) => posted.push(msg) },
		console: {
			log: (...a) => calls.push(["log", a]),
			warn: (...a) => calls.push(["warn", a]),
			error: (...a) => calls.push(["error", a]),
			clear: () => calls.push(["clear"]),
		},
		addEventListener: (type, fn) => {
			listeners[type] = fn;
		},
	};
	return { win, posted, listeners, calls };
}

test("the page's console output reaches the simulator, formatted the way a browser shows it", () => {
	const { win, posted, calls } = fakeWindow();
	leoConsoleHook(win, 7);
	win.console.log("arr", [5, 3, "x"], { a: 1, b: [2] });
	win.console.warn("careful");
	win.console.error(new TypeError("boom"));
	win.console.info(
		() => 1,
		function named() {},
	);
	win.console.log(
		{ nodeType: 1, nodeName: "DIV", id: "bars" },
		null,
		undefined,
	);
	win.console.log([[[[1]]]]);
	assert.deepEqual(posted, [
		{
			leoConsole: 7,
			level: "log",
			text: "arr (3) [5, 3, 'x'] {a: 1, b: [2]}",
		},
		{ leoConsole: 7, level: "warn", text: "careful" },
		{ leoConsole: 7, level: "error", text: "TypeError: boom" },
		{ leoConsole: 7, level: "log", text: "ƒ () ƒ named()" },
		{ leoConsole: 7, level: "log", text: '<div id="bars"> null undefined' },
		{ leoConsole: 7, level: "log", text: "(1) [[[Array(1)]]]" },
	]);
	assert.deepEqual(
		calls.map((c) => c[0]),
		["log", "warn", "error", "log", "log"],
	);
});

test("uncaught errors, rejected promises and console.clear are reported", () => {
	const { win, posted, listeners } = fakeWindow();
	leoConsoleHook(win, 1);
	listeners.error({
		message:
			"Uncaught SyntaxError: await is only valid in async functions and the top level bodies of modules",
	});
	listeners.error({ message: "ReferenceError: x is not defined" });
	listeners.unhandledrejection({ reason: new Error("no") });
	win.console.clear();
	assert.deepEqual(
		posted.map((m) => [m.level, m.text]),
		[
			[
				"error",
				"Uncaught SyntaxError: await is only valid in async functions and the top level bodies of modules",
			],
			["error", "Uncaught ReferenceError: x is not defined"],
			["error", "Uncaught (in promise) Error: no"],
			["clear", ""],
		],
	);
});

test("a value that cannot be formatted does not break the page's own logging", () => {
	const { win, posted, calls } = fakeWindow();
	leoConsoleHook(win, 1);
	const bad = {
		get x() {
			throw new Error("getter");
		},
	};
	win.console.log(bad);
	assert.equal(posted[0].text, "[object]");
	assert.equal(calls.length, 1);
});

test("the hook injected into the page is self-contained", () => {
	const doc = consolePreviewSrcdoc(
		"<html><head></head><body></body></html>",
		3,
	);
	const body = doc.match(/<script>([\s\S]*?)<\/script>/)[1];
	const { win, posted } = fakeWindow();
	new Function("window", body)(win);
	win.console.log([1, 2]);
	assert.deepEqual(posted, [
		{ leoConsole: 3, level: "log", text: "(2) [1, 2]" },
	]);
});

test("the hook goes before every script of the page", () => {
	const s = "S$&";
	assert.equal(
		withHeadScript(
			'<!doctype html><html><head lang="en"><script>a</script>',
			s,
		),
		'<!doctype html><html><head lang="en"><script>S$&</script><script>a</script>',
	);
	assert.equal(
		withHeadScript("<html><body><script>a</script>", s),
		"<html><script>S$&</script><body><script>a</script>",
	);
	assert.equal(
		withHeadScript("<!DOCTYPE html><p>x</p>", s),
		"<!DOCTYPE html><script>S$&</script><p>x</p>",
	);
	assert.equal(withHeadScript("<p>x</p>", s), "<script>S$&</script><p>x</p>");
});

test("repeated lines are counted, clear empties the console, and it keeps the last 500", () => {
	let lines = [];
	lines = addConsoleLine(lines, "log", "a");
	lines = addConsoleLine(lines, "log", "a");
	lines = addConsoleLine(lines, "error", "a");
	assert.deepEqual(lines, [
		{ level: "log", text: "a", count: 2 },
		{ level: "error", text: "a", count: 1 },
	]);
	assert.deepEqual(addConsoleLine(lines, "clear", ""), []);
	let many = [];
	for (let i = 0; i < 600; i++) many = addConsoleLine(many, "log", String(i));
	assert.equal(many.length, 500);
	assert.equal(many[0].text, "100");
});
