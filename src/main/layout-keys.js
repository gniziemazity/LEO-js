const { execFile } = require("child_process");

const LOOKUP_TIMEOUT_MS = 15000;
const PLAIN_KEY_MAX = 0xff;
const SHIFT = 1;
const CTRL_ALT = 6;

function charRange(from, to) {
	return Array.from({ length: to - from + 1 }, (_, i) =>
		String.fromCharCode(from + i),
	);
}

const ALT_GR_CANDIDATES = [...charRange(0x21, 0x7e), ...charRange(0xa1, 0xff)];

const OEM_ACCELERATORS = new Map([
	[0xba, ";"],
	[0xbb, "="],
	[0xbc, ","],
	[0xbd, "-"],
	[0xbe, "."],
	[0xbf, "/"],
	[0xc0, "`"],
	[0xdb, "["],
	[0xdc, "\\"],
	[0xdd, "]"],
	[0xde, "'"],
]);

const LOOKUP_TYPE = `Add-Type -Namespace Leo -Name Layout -MemberDefinition '[DllImport("user32.dll")] public static extern short VkKeyScanW(char ch);'
`;

function needsLayout(key) {
	return typeof key === "string" && key.length === 1 && key > "\x7f";
}

function acceleratorForVirtualKey(vk) {
	const digit = vk >= 0x30 && vk <= 0x39;
	const letter = vk >= 0x41 && vk <= 0x5a;
	if (digit || letter) return String.fromCharCode(vk);
	return OEM_ACCELERATORS.get(vk) || null;
}

function layoutChars(keys) {
	const lower = (keys || []).map((key) => String(key).toLowerCase());
	return [...new Set(lower.filter(needsLayout))];
}

function lookupScript(chars) {
	const codes = chars.map((ch) => ch.charCodeAt(0)).join(",");
	return `${LOOKUP_TYPE}foreach ($c in @(${codes})) { "$c $([Leo.Layout]::VkKeyScanW([char]$c))" }\n`;
}

function parseScans(stdout) {
	const scans = new Map();
	for (const line of String(stdout).split(/\r?\n/)) {
		const match = /^(\d+) (-?\d+)$/.exec(line.trim());
		if (!match) continue;
		scans.set(String.fromCharCode(Number(match[1])), Number(match[2]));
	}
	return scans;
}

function acceleratorForScan(scan) {
	const plain = scan >= 0 && scan <= PLAIN_KEY_MAX;
	return plain ? acceleratorForVirtualKey(scan) : null;
}

function parseLookup(stdout) {
	const found = new Map();
	for (const [ch, scan] of parseScans(stdout)) {
		found.set(ch, acceleratorForScan(scan));
	}
	return found;
}

function altGrKeyFor(ch, scan) {
	if (scan < 0) return null;
	const state = (scan >> 8) & 0xff;
	if ((state & ~SHIFT) !== CTRL_ALT) return null;
	const vk = scan & 0xff;
	const digit = vk >= 0x30 && vk <= 0x39;
	const letter = vk >= 0x41 && vk <= 0x5a;
	let key = null;
	if (digit || letter) key = String.fromCharCode(vk).toLowerCase();
	else if (ch <= "\x7f") key = ch;
	if (!key) return null;
	return { key, shift: (state & SHIFT) === SHIFT };
}

function altGrKeys(scans) {
	const found = new Map();
	for (const [ch, scan] of scans) {
		const altGr = altGrKeyFor(ch, scan);
		if (altGr) found.set(ch, altGr);
	}
	return found;
}

function runPowerShell(script) {
	return new Promise((resolve) => {
		execFile(
			"powershell.exe",
			[
				"-NoProfile",
				"-NonInteractive",
				"-ExecutionPolicy",
				"Bypass",
				"-EncodedCommand",
				Buffer.from(script, "utf16le").toString("base64"),
			],
			{ windowsHide: true, timeout: LOOKUP_TIMEOUT_MS },
			(error, stdout) => resolve(error ? null : stdout),
		);
	});
}

function layoutFrom(stdout, hotkeyChars) {
	const scans = parseScans(stdout);
	const accelerators = new Map();
	for (const ch of hotkeyChars) {
		if (scans.has(ch))
			accelerators.set(ch, acceleratorForScan(scans.get(ch)));
	}
	return { accelerators, altGr: altGrKeys(scans) };
}

async function lookupLayout(keys) {
	const hotkeyChars = layoutChars(keys);
	if (process.platform !== "win32") return layoutFrom("", hotkeyChars);
	const chars = [...new Set([...hotkeyChars, ...ALT_GR_CANDIDATES])];
	const stdout = await runPowerShell(lookupScript(chars));
	return layoutFrom(stdout === null ? "" : stdout, hotkeyChars);
}

module.exports = {
	needsLayout,
	acceleratorForVirtualKey,
	layoutChars,
	lookupScript,
	parseLookup,
	altGrKeyFor,
	layoutFrom,
	lookupLayout,
};
