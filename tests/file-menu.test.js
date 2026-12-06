"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadModule } = require("./helpers/load-module");

function fileMenuLabels(open) {
	let built = null;
	const { createApplicationMenu } = loadModule("src/main/app-menu.js", {
		electron: {
			app: {},
			Menu: {
				buildFromTemplate: (template) => template,
				setApplicationMenu: (menu) => {
					built = menu;
				},
			},
		},
		"./state": { send() {} },
		"./lesson-tools": {
			LESSON_TOOLS: [],
			getCourseMenuState: () => ({ open, plans: [], currentPath: "" }),
			cachedToolAvailability: () => ({}),
		},
	});
	createApplicationMenu();
	return built[0].submenu.map((item) => item.label || "-");
}

test("Add Students and Print QR Cards are listed only while a course is open", () => {
	const closed = fileMenuLabels(false);
	assert.ok(!closed.includes("Add Students…"));
	assert.ok(!closed.includes("Print QR Cards…"));
	const open = fileMenuLabels(true);
	assert.ok(open.includes("Add Students…"));
	assert.ok(open.includes("Print QR Cards…"));
});

test("hiding them leaves no doubled separator in the File menu", () => {
	for (const open of [false, true]) {
		const labels = fileMenuLabels(open);
		assert.ok(labels.every((l, i) => l !== "-" || labels[i - 1] !== "-"));
		assert.notEqual(labels[0], "-");
		assert.equal(labels[labels.length - 1], "Exit");
	}
});
