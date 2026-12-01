"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const QRCode = require("qrcode");

const InteractionView = require("../src/shared/interaction-view");
const {
	buildQrCardsHtml,
	CARD_SIZES,
	BAND_COLORS,
	GROUP_SIZE,
	bandColor,
} = require("../src/renderer/qr-cards");

const VENDOR = path.resolve(
	__dirname,
	"..",
	"src/shared/vendor/zxing-wasm-3.1.6",
);

function loadReader() {
	const code = fs.readFileSync(path.join(VENDOR, "zxing-reader.js"), "utf8");
	const ZXingWASM = new Function(`${code}\nreturn ZXingWASM;`)();
	const wasm = fs.readFileSync(path.join(VENDOR, "zxing_reader.wasm"));
	ZXingWASM.prepareZXingModule({
		overrides: {
			instantiateWasm(imports, done) {
				WebAssembly.instantiate(wasm, imports).then(({ instance }) =>
					done(instance),
				);
				return {};
			},
		},
	});
	return ZXingWASM;
}

function paintCard(image, text, x0, y0, scale, turned = false) {
	const qr = QRCode.create(text, { errorCorrectionLevel: "H" }).modules;
	for (let y = 0; y < qr.size; y++)
		for (let x = 0; x < qr.size; x++) {
			if (!(turned ? qr.get(x, qr.size - 1 - y) : qr.get(y, x))) continue;
			for (let dy = 0; dy < scale; dy++)
				for (let dx = 0; dx < scale; dx++) {
					const i =
						((y0 + y * scale + dy) * image.width + x0 + x * scale + dx) *
						4;
					image.data[i] = image.data[i + 1] = image.data[i + 2] = 0;
				}
		}
}

test("the vendored reader finds every card in one photo, at any size or turn", async () => {
	const image = { width: 1400, height: 700 };
	image.data = new Uint8ClampedArray(image.width * image.height * 4).fill(255);
	const cards = [
		["1", 3, false],
		["2", 4, true],
		["7", 6, false],
		["12", 3, true],
		["23", 8, false],
		["31", 5, false],
		["https://192.168.1.5:8080/?t=abc", 3, false],
		["999", 4, false],
	];
	let x = 30;
	let y = 30;
	for (const [text, scale, turned] of cards) {
		paintCard(image, text, x, y, scale, turned);
		x += 300;
		if (x > image.width - 300) {
			x = 30;
			y += 330;
		}
	}

	const reads = await loadReader().readBarcodes(image, {
		formats: ["QRCode"],
		tryHarder: true,
	});
	const texts = reads.map((r) => r.text).sort();
	assert.deepEqual(texts, cards.map(([t]) => t).sort());
	for (const read of reads) {
		for (const corner of ["topLeft", "topRight", "bottomRight", "bottomLeft"])
			assert.ok(
				Number.isFinite(read.position[corner].x),
				"corners to outline",
			);
	}

	const students = Array.from({ length: 40 }, (_, i) => `S${i + 1}`);
	const ids = InteractionView.rosterIds(
		reads.map((r) => InteractionView.parseStudentId(r.text)),
		students,
	);
	assert.deepEqual(
		ids,
		[1, 2, 7, 12, 23, 31],
		"the URL and 999 are not cards",
	);
});

function startCardWorker() {
	const shared = path.resolve(__dirname, "..", "src/shared");
	const location = new URL("http://phone.test/remote/card-reader-worker.js");
	const onDisk = (url) =>
		path.join(shared, decodeURIComponent(new URL(url, location).pathname));
	const posted = [];
	const scope = {
		location,
		WorkerGlobalScope: function WorkerGlobalScope() {},
		WebAssembly,
		Response,
		URL,
		TextDecoder,
		TextEncoder,
		console,
		setTimeout,
		clearTimeout,
		fetch: async (url) =>
			new Response(fs.readFileSync(onDisk(url)), {
				headers: { "content-type": "application/wasm" },
			}),
		postMessage: (message) => posted.push(message),
	};
	scope.self = scope;
	scope.importScripts = (url) =>
		vm.runInContext(fs.readFileSync(onDisk(url), "utf8"), scope);
	vm.createContext(scope);
	vm.runInContext(
		fs.readFileSync(
			path.join(shared, "remote/card-reader-worker.js"),
			"utf8",
		),
		scope,
	);
	return { scope, posted };
}

test("the card reader worker loads the vendored reader by its own path and answers with the codes", async () => {
	const { scope, posted } = startCardWorker();
	const image = { width: 700, height: 320 };
	image.data = new Uint8ClampedArray(image.width * image.height * 4).fill(255);
	paintCard(image, "4", 30, 30, 7);
	paintCard(image, "17", 380, 40, 5, true);
	await scope.onmessage({
		data: {
			id: 3,
			width: image.width,
			height: image.height,
			pixels: image.data.buffer,
		},
	});
	assert.equal(posted.length, 1);
	const reply = JSON.parse(JSON.stringify(posted[0]));
	assert.equal(reply.id, 3);
	assert.deepEqual(reply.reads.map((r) => r.text).sort(), ["17", "4"]);
	assert.deepEqual(reply.reads.find((r) => r.text === "4").position.topLeft, {
		x: 30,
		y: 30,
	});
});

test("the cards carry numbers, not names, so they can be kept for the next class", async () => {
	const html = await buildQrCardsHtml(["Zoe", null, "<b>Ana</b>"], "Web 101");
	const cards = html
		.slice(
			html.indexOf('<main class="cards">'),
			html.indexOf('<main class="strips">'),
		)
		.split('<section class="card">')
		.slice(1);
	assert.equal(
		cards.length,
		3,
		"every number up to the highest, a gap included: the cards are reused",
	);
	cards.forEach((card, i) =>
		assert.match(card, new RegExp(`<div class="number">${i + 1}</div>`)),
	);
	assert.ok(!cards.join("").includes("Zoe"), "no name is printed on a card");
	const svg = await QRCode.toString("3", {
		type: "svg",
		errorCorrectionLevel: "H",
		margin: 4,
	});
	assert.ok(cards[2].includes(svg), "the code holds exactly the number");
	assert.match(html, /<title>QR cards - Web 101<\/title>/);
});

test("one name strip per student, in card order, carrying the card's number", async () => {
	const html = await buildQrCardsHtml(["Zoe", null, "<b>Ana</b>"], "");
	const strips = [
		...html.matchAll(
			/<section class="strip" style="border-left-color: (#[0-9a-f]+)"><span class="strip-name">(.*?)<\/span><span class="strip-number">(\d+)<\/span>/g,
		),
	].map((m) => [m[2], m[3], m[1]]);
	assert.deepEqual(strips, [
		["Zoe", "1", bandColor(1)],
		["&lt;b&gt;Ana&lt;/b&gt;", "3", bandColor(3)],
	]);
	assert.match(html, /<title>QR cards<\/title>/);
});

test("the band color changes every ten numbers, so a group can be found by color", () => {
	assert.equal(bandColor(1), bandColor(10));
	assert.notEqual(bandColor(10), bandColor(11));
	const groups = new Set(
		Array.from({ length: BAND_COLORS.length }, (_, g) =>
			bandColor(g * GROUP_SIZE + 1),
		),
	);
	assert.equal(groups.size, BAND_COLORS.length, "no two groups alike");
	assert.equal(
		bandColor(BAND_COLORS.length * GROUP_SIZE + 1),
		bandColor(1),
		"and the colors come round again",
	);
});

test("each card size fits its count on an A4 page, band, code, number and strip included", () => {
	const width = 210 - 2 * 12;
	const height = 297 - 2 * 12;
	for (const {
		key,
		perPage,
		card,
		band,
		qr,
		number,
		strip,
		name,
	} of CARD_SIZES) {
		const [w, h] = card;
		assert.equal(
			Math.floor(width / w) * Math.floor(height / h),
			perPage,
			`${key}: ${perPage} cards per page`,
		);
		assert.ok(qr <= w, `${key}: the code fits the card's width`);
		assert.ok(strip[0] <= w, `${key}: the strip fits the card's width`);
		assert.ok(
			band + qr + number * 1.1 + strip[1] + 2 <= h,
			`${key}: the band, the code, the number and the strip fit the card's height`,
		);
		assert.ok(
			name * 1.15 * 2 <= strip[1],
			`${key}: a two-line name fits its strip`,
		);
	}
});
