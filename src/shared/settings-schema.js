const COLOR_SETTINGS = [
	{ key: "codeColor", domId: "codeColor", value: "#ffffff" },
	{ key: "noteColor", domId: "noteColor", value: "#fff9c4" },
	{ key: "questionColor", domId: "questionColor", value: "#facaca" },
	{ key: "imageColor", domId: "imageColor", value: "#bbdefb" },
	{ key: "snippetColor", domId: "snippetColor", value: "#f0f0f0" },
	{ key: "goToColor", domId: "goToColor", value: "#424242" },
	{ key: "goToTextColor", domId: "goToTextColor", value: "#3498db" },
	{ key: "activeBlockColor", domId: "activeBlockColor", value: "#2c3e50" },
	{ key: "selectedBlockColor", domId: "selectedBlockColor", value: "#f0f8ff" },
	{
		key: "activeBlockTextColor",
		domId: "activeBlockTextColor",
		value: "#f1c40f",
	},
	{ key: "cursor", domId: "cursorColor", value: "#e74c3c" },
	{ key: "selectedBorder", domId: "selectedBorderColor", value: "#3498db" },
	{ key: "textColor", domId: "textColor", value: "#000000" },
];

const HOTKEY_SETTINGS = [
	{
		key: "toggleActive",
		domId: "toggleActiveKey",
		value: "CommandOrControl+P",
		channel: "hotkey-toggle-active",
	},
	{
		key: "stepBackward",
		domId: "stepBackwardKey",
		value: "CommandOrControl+Left",
		channel: "hotkey-step-backward",
		step: -1,
	},
	{
		key: "stepForward",
		domId: "stepForwardKey",
		value: "CommandOrControl+Right",
		channel: "hotkey-step-forward",
		step: 1,
	},
	{
		key: "alwaysOnTop",
		domId: "alwaysOnTopKey",
		value: "CommandOrControl+Shift+Space",
	},
	{
		key: "toggleTransparency",
		domId: "toggleTransparencyKey",
		value: "CommandOrControl+Shift+T",
	},
	{
		key: "toggleWindow",
		domId: "toggleWindowKey",
		value: "CommandOrControl+L",
	},
	{
		key: "confirmPopup",
		domId: "confirmPopupKey",
		value: "CommandOrControl+Enter",
	},
];

const SPACE_KEY_SHOWN_AS = "␣";

function typingHotkeysToText(keys) {
	return keys.join("").replaceAll(" ", SPACE_KEY_SHOWN_AS);
}

function typingHotkeysFromText(text) {
	const keys = text.replaceAll(SPACE_KEY_SHOWN_AS, " ").split("");
	return [...new Set(keys)].filter((key) => key === " " || key.trim());
}

function popupsShown(settings) {
	return settings?.showPopups !== false;
}

function popupsPause(settings) {
	return popupsShown(settings) && settings?.pauseAtPopups !== false;
}

function defaultsFrom(settings) {
	const out = {};
	for (const s of settings) out[s.key] = s.value;
	return out;
}

function domFieldsFor(settings) {
	return settings.map((s) => [s.domId, s.key]);
}

module.exports = {
	COLOR_SETTINGS,
	HOTKEY_SETTINGS,
	defaultsFrom,
	domFieldsFor,
	typingHotkeysToText,
	typingHotkeysFromText,
	popupsShown,
	popupsPause,
};
