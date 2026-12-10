"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { buildConnection } = require("./helpers/remote-connection");
const LEOBroadcastServer = require("../src/main/websocket-server");

function phone() {
	const calls = [];
	const orientation = {
		lock: (to) => {
			calls.push(`lock ${to}`);
			return Promise.resolve();
		},
		unlock: () => calls.push("unlock"),
	};
	const c = buildConnection({ screen: { orientation } });
	c.document.fullscreenElement = {};
	return { c, calls };
}

test("the phone is held upright by default, in fullscreen and on every tap", () => {
	const { c, calls } = phone();
	c.fire("fullscreenchange");
	c.fire("pointerdown");
	assert.deepEqual(calls, ["lock portrait", "lock portrait"]);
});

test("with Force Portrait off the phone is let go and turns with the device", () => {
	const { c, calls } = phone();
	c.api.setForcePortrait(false);
	assert.deepEqual(
		calls,
		["unlock"],
		"a lock taken earlier is released at once",
	);

	c.fire("fullscreenchange");
	c.fire("pointerdown");
	c.api.setForcePortrait(false);
	assert.deepEqual(
		calls,
		["unlock"],
		"entering fullscreen no longer locks, and settings arriving again change nothing",
	);

	c.api.setForcePortrait(true);
	assert.deepEqual(
		calls,
		["unlock", "lock portrait"],
		"on again locks at once",
	);
});

test("a phone without the orientation API is left alone either way", () => {
	const c = buildConnection();
	c.document.fullscreenElement = {};
	c.api.setForcePortrait(false);
	c.api.setForcePortrait(true);
	c.fire("fullscreenchange");
});

function get(port, path) {
	return new Promise((resolve, reject) => {
		http
			.get({ host: "127.0.0.1", port, path }, (res) => {
				let body = "";
				res.on("data", (d) => (body += d));
				res.on("end", () => resolve({ res, body }));
			})
			.on("error", reject);
	});
}

test("the manifest a home-screen remote launches with follows the setting", async () => {
	const server = new LEOBroadcastServer(0);
	await server.start();
	try {
		const { port } = server.server.address();

		let { res, body } = await get(port, "/manifest.json");
		assert.match(res.headers["content-type"], /^application\/manifest\+json/);
		assert.equal(res.headers["cache-control"], "no-cache");
		const manifest = JSON.parse(body);
		assert.equal(manifest.orientation, "portrait", "before settings arrive");
		assert.equal(manifest.display, "fullscreen");

		server.updateSettings({ forcePortrait: false });
		({ body } = await get(port, "/manifest.json"));
		assert.equal(JSON.parse(body).orientation, "any");

		server.updateSettings({ forcePortrait: true });
		({ body } = await get(port, "/manifest.json"));
		assert.equal(JSON.parse(body).orientation, "portrait");
	} finally {
		server.wss.close();
		await new Promise((resolve) => server.server.close(resolve));
	}
});
