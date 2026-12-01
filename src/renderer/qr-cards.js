const QRCode = require("qrcode");

const QR_CARDS_FILE = "qr-cards.html";
const SIZE_STORAGE_KEY = "leo-qr-card-size";
const VIEW_STORAGE_KEY = "leo-qr-card-view";
const VIEWS = ["cards", "strips"];
const GROUP_SIZE = 10;
const BAND_COLORS = [
	"#007acc",
	"#e07020",
	"#66bb6a",
	"#8e44ad",
	"#cc2222",
	"#ffdc00",
];

const CARD_SIZES = [
	{
		key: "page",
		perPage: 1,
		card: [186, 272],
		band: 10,
		qr: 175,
		number: 26,
		strip: [160, 36],
		name: 13,
	},
	{
		key: "large",
		perPage: 4,
		card: [92.5, 135],
		band: 6,
		qr: 85,
		number: 13,
		strip: [84, 18],
		name: 6.5,
	},
	{
		key: "medium",
		perPage: 9,
		card: [61.5, 90],
		band: 4,
		qr: 55,
		number: 9,
		strip: [56, 12],
		name: 4.5,
	},
	{
		key: "small",
		perPage: 16,
		card: [46, 67.5],
		band: 3,
		qr: 40,
		number: 7,
		strip: [42, 10],
		name: 3.6,
	},
];

function escapeHtml(text) {
	return String(text).replace(
		/[&<>"']/g,
		(ch) =>
			({
				"&": "&amp;",
				"<": "&lt;",
				">": "&gt;",
				'"': "&quot;",
				"'": "&#39;",
			})[ch],
	);
}

function bandColor(number) {
	return BAND_COLORS[
		Math.floor((number - 1) / GROUP_SIZE) % BAND_COLORS.length
	];
}

function cardSvg(number) {
	return QRCode.toString(String(number), {
		type: "svg",
		errorCorrectionLevel: "H",
		margin: 4,
	});
}

function sizeCss({ key, card, band, qr, number, strip, name }) {
	const at = `body.size-${key}`;
	return [
		`${at} .card { width: ${card[0]}mm; height: ${card[1]}mm; }`,
		`${at} .band { border-top-width: ${band}mm; }`,
		`${at} .qr svg { width: ${qr}mm; height: ${qr}mm; }`,
		`${at} .number { font-size: ${number}mm; }`,
		`${at} .slot, ${at} .strip { width: ${strip[0]}mm; height: ${strip[1]}mm; }`,
		`${at} .strip { font-size: ${name}mm; border-left-width: ${band / 2}mm; }`,
	].join("\n");
}

function sizeButton({ key, perPage }) {
	const pressed = key === CARD_SIZES[0].key;
	return `<button type="button" data-size="${key}" aria-pressed="${pressed}">${perPage} per page</button>`;
}

function viewButton(view, label) {
	const pressed = view === VIEWS[0];
	return `<button type="button" data-view="${view}" aria-pressed="${pressed}">${label}</button>`;
}

async function buildQrCardsHtml(students, courseName) {
	const cards = [];
	for (let number = 1; number <= students.length; number++) {
		cards.push(
			`<section class="card"><div class="band" style="border-top-color: ${bandColor(number)}"></div>` +
				`<div class="card-body"><div class="qr">${await cardSvg(number)}</div>` +
				`<div class="number">${number}</div><div class="slot"></div></div></section>`,
		);
	}
	const strips = [];
	students.forEach((name, idx) => {
		if (name == null) return;
		const number = idx + 1;
		strips.push(
			`<section class="strip" style="border-left-color: ${bandColor(number)}">` +
				`<span class="strip-name">${escapeHtml(name)}</span>` +
				`<span class="strip-number">${number}</span></section>`,
		);
	});
	const title = escapeHtml(`QR cards${courseName ? " - " + courseName : ""}`);
	const sizes = JSON.stringify(CARD_SIZES.map((size) => size.key));
	const views = JSON.stringify(VIEWS);
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<style>
@page { size: A4; margin: 12mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: "Segoe UI", system-ui, sans-serif; color: #000; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.toolbar { position: sticky; top: 0; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 16px; background: #eee; font-size: 15px; }
.toolbar button { font: inherit; padding: 4px 12px; border: 1px solid #888; border-radius: 4px; background: #fff; cursor: pointer; }
.toolbar button[aria-pressed="true"] { background: #222; border-color: #222; color: #fff; }
.cards, .strips { display: flex; flex-wrap: wrap; justify-content: center; align-content: flex-start; }
body.view-cards .strips, body.view-strips .cards, body.view-cards .hint-strips, body.view-strips .hint-cards { display: none; }
.card { display: flex; flex-direction: column; overflow: hidden; break-inside: avoid; text-align: center; }
.band { flex: 0 0 auto; border-top-style: solid; }
.card-body { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1mm; }
.qr svg { display: block; }
.number { font-weight: 700; line-height: 1.1; }
.slot { border: 0.3mm dashed #aaa; border-radius: 1mm; }
.strip { position: relative; display: flex; align-items: center; justify-content: center; overflow: hidden; break-inside: avoid; padding: 0 3mm; border-left-style: solid; outline: 0.2mm dashed #aaa; outline-offset: -0.1mm; text-align: center; }
.strip-name { line-height: 1.15; overflow-wrap: anywhere; }
.strip-number { position: absolute; right: 1.5mm; bottom: 0.5mm; font-size: 0.45em; font-weight: 700; color: #595959; }
body:not(.size-page) .card { outline: 0.2mm dashed #aaa; outline-offset: -0.1mm; }
body.size-page .cards { display: block; }
body.size-page.view-strips .cards { display: none; }
body.size-page .card { margin: 0 auto; break-after: page; }
body.size-page .card:last-child { break-after: auto; }
${CARD_SIZES.map(sizeCss).join("\n")}
@media print { .toolbar { display: none; } }
</style>
</head>
<body class="size-${CARD_SIZES[0].key} view-${VIEWS[0]}">
<div class="toolbar">
<span>${viewButton("cards", "Cards")} ${viewButton("strips", "Name strips")}</span>
<span>${CARD_SIZES.map(sizeButton).join(" ")}</span>
<span class="hint-cards">${cards.length} cards. Print them once on thick card and keep them: the numbers stay the same every year. Ctrl+P prints the size shown.</span>
<span class="hint-strips">${strips.length} name strips. Strip 7 goes on card 7. Print on removable sticker paper, or stick them on with removable tape. Ctrl+P prints the size shown.</span>
</div>
<main class="cards">
${cards.join("\n")}
</main>
<main class="strips">
${strips.join("\n")}
</main>
<script>
(function () {
	var sizes = ${sizes};
	var views = ${views};
	var current = { size: sizes[0], view: views[0] };
	function apply() {
		document.body.className = "size-" + current.size + " view-" + current.view;
		document.querySelectorAll("[data-size]").forEach(function (b) {
			b.setAttribute("aria-pressed", String(b.dataset.size === current.size));
		});
		document.querySelectorAll("[data-view]").forEach(function (b) {
			b.setAttribute("aria-pressed", String(b.dataset.view === current.view));
		});
	}
	function remember(key, value) {
		try { localStorage.setItem(key, value); } catch (e) {}
	}
	function recall(key, allowed) {
		var saved = null;
		try { saved = localStorage.getItem(key); } catch (e) {}
		return allowed.indexOf(saved) !== -1 ? saved : null;
	}
	document.querySelectorAll("[data-size]").forEach(function (b) {
		b.addEventListener("click", function () {
			current.size = b.dataset.size;
			remember("${SIZE_STORAGE_KEY}", current.size);
			apply();
		});
	});
	document.querySelectorAll("[data-view]").forEach(function (b) {
		b.addEventListener("click", function () {
			current.view = b.dataset.view;
			remember("${VIEW_STORAGE_KEY}", current.view);
			apply();
		});
	});
	current.size = recall("${SIZE_STORAGE_KEY}", sizes) || current.size;
	current.view = recall("${VIEW_STORAGE_KEY}", views) || current.view;
	apply();
})();
</script>
</body>
</html>
`;
}

module.exports = {
	QR_CARDS_FILE,
	CARD_SIZES,
	BAND_COLORS,
	GROUP_SIZE,
	bandColor,
	buildQrCardsHtml,
};
