const { execFile } = require("child_process");

const LOOKUP_TIMEOUT_MS = 15000;
const PLAIN_KEY_MAX = 0xff;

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

function parseLookup(stdout) {
	const found = new Map();
	for (const line of String(stdout).split(/\r?\n/)) {
		const match = /^(\d+) (-?\d+)$/.exec(line.trim());
		if (!match) continue;
		const scan = Number(match[2]);
		const plain = scan >= 0 && scan <= PLAIN_KEY_MAX;
		found.set(
			String.fromCharCode(Number(match[1])),
			plain ? acceleratorForVirtualKey(scan) : null,
		);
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

async function lookupLayoutKeys(keys) {
	const chars = layoutChars(keys);
	if (!chars.length || process.platform !== "win32") return new Map();
	const stdout = await runPowerShell(lookupScript(chars));
	return stdout === null ? new Map() : parseLookup(stdout);
}

module.exports = {
	needsLayout,
	acceleratorForVirtualKey,
	layoutChars,
	lookupScript,
	parseLookup,
	lookupLayoutKeys,
};
