const { globalShortcut } = require("electron");
const state = require("./state");
const { isMacOS } = require("./platform");
const { HOTKEY_SETTINGS } = require("../shared/settings-schema");
const { needsLayout, lookupLayout } = require("./layout-keys");

const CHORD_GUARD_MS = 150;
const KEY_REPEAT_GAP_MS = 150;
const KEY_REPEAT_DELAY_MS = 1200;
const MODIFIER_ORDER = ["Control", "Alt", "Shift"];
const MODIFIER_ALIASES = {
	commandorcontrol: "Control",
	cmdorctrl: "Control",
	control: "Control",
	ctrl: "Control",
	alt: "Alt",
	option: "Alt",
	shift: "Shift",
};

const SPACE = " ";

const swallow = () => {};

function keyNamed(name) {
	const key = String(name).toLowerCase();
	return key === "space" ? SPACE : key;
}

function takesGuards(key) {
	return key === SPACE || /^[a-z]$/i.test(String(key));
}

function oncePerPress(callback) {
	let lastCall = -Infinity;
	let pending = null;
	return () => {
		const now = Date.now();
		const gap = now - lastCall;
		lastCall = now;
		if (pending) {
			clearTimeout(pending);
			pending = null;
			return;
		}
		if (gap < KEY_REPEAT_GAP_MS) return;
		if (gap >= KEY_REPEAT_DELAY_MS) {
			callback();
			return;
		}
		pending = setTimeout(() => {
			pending = null;
			callback();
		}, KEY_REPEAT_GAP_MS);
	};
}

function guardedChordModifiers(accelerator) {
	const parts = String(accelerator).split("+");
	if (!takesGuards(keyNamed(parts.pop()))) return null;
	const held = parts.map((part) => MODIFIER_ALIASES[part.toLowerCase()]);
	if (held.includes(undefined)) return null;
	return MODIFIER_ORDER.filter((name) => held.includes(name)).join("+");
}

class HotkeyManager {
	constructor(settingsManager) {
		this.settingsManager = settingsManager;
		this.confirmPopupKey = null;
		this.confirmCallback = null;
		this.confirmOverride = null;
		this.pasteKey = null;
		this.remoteConnected = false;
		this.chordLayers = new Map();
		this.layoutAccelerators = new Map();
		this.altGrKeys = new Map();
	}

	acceleratorFor(key) {
		const lower = String(key).toLowerCase();
		if (needsLayout(lower)) return this.layoutAccelerators.get(lower) || null;
		return key === SPACE ? "Space" : key;
	}

	altGrKeyFor(char) {
		return this.altGrKeys.get(char) || null;
	}

	async refreshLayoutKeys() {
		try {
			const typing = () => this.settingsManager.get("hotkeys.typing") || [];
			const { accelerators: found, altGr } = await lookupLayout(typing());
			this.altGrKeys = altGr;
			const moved = [];
			let changed = false;
			for (const [key, accelerator] of found) {
				const before = this.layoutAccelerators.get(key);
				if (before === accelerator) continue;
				changed = true;
				this.layoutAccelerators.set(key, accelerator);
				if (before) moved.push(before);
				if (!accelerator) {
					console.warn(
						`[LEO] hotkey unavailable: ${key} is not on this keyboard layout`,
					);
				}
			}
			if (!changed) return;
			if (state.isActive) this.registerAutoTypingHotkeys();
			const wanted = new Set(
				typing().map((key) => this.acceleratorFor(key)),
			);
			for (const accelerator of moved) {
				if (!wanted.has(accelerator))
					globalShortcut.unregister(accelerator);
			}
		} catch (error) {
			console.error("[LEO] keyboard layout lookup failed:", error);
		}
	}

	handleKey(letter) {
		if (!state.isActive) return;
		if (state.onPopupKey && state.onPopupKey()) return;
		if (state.isPaused) return;

		const hotkeyMode = this.settingsManager.get("hotkeyMode");

		if (hotkeyMode === "auto-run") {
			if (state.isAutoRunning) return;

			state.lock();
			state.startAutoRun();
			this.registerEscapeForAutoRun();
			state.send("start-auto-run");
		} else {
			if (state.isLocked) {
				state.queueAdvance(letter);
			} else {
				state.lock();
				state.send("advance-cursor");
			}
		}
	}

	step(delta) {
		if (state.onStepKey && state.onStepKey(delta)) return;
		const h = HOTKEY_SETTINGS.find((s) => s.step === delta);
		if (h) state.send(h.channel);
	}

	registerSystemShortcuts() {
		const shortcuts = this.settingsManager.get("hotkeys");
		const hold = (accelerator, callback, toggle = false) => {
			const modifiers = guardedChordModifiers(accelerator);
			const fire = toggle ? oncePerPress(callback) : callback;
			globalShortcut.register(accelerator, () => {
				if (modifiers && this.chordLayers.has(modifiers)) return;
				fire();
			});
		};

		for (const h of HOTKEY_SETTINGS) {
			if (!h.channel) continue;
			hold(
				shortcuts[h.key],
				() => {
					if (h.step) this.step(h.step);
					else state.send(h.channel);
				},
				!h.step,
			);
		}

		hold(
			shortcuts.alwaysOnTop,
			() => {
				if (!state.mainWindow || state.mainWindow.isDestroyed()) return;
				const isTop = state.mainWindow.isAlwaysOnTop();
				state.mainWindow.setAlwaysOnTop(!isTop);
			},
			true,
		);

		hold(
			shortcuts.toggleTransparency,
			() => {
				if (!state.mainWindow) return;
				const current = state.mainWindow.getOpacity();
				state.mainWindow.setOpacity(current < 0.9 ? 1.0 : 0.5);
			},
			true,
		);

		hold(
			shortcuts.toggleWindow,
			() => {
				if (state.onToggleWindow) state.onToggleWindow();
			},
			true,
		);
	}

	guardChord(modifiers, chordKey) {
		if (!state.isActive || !this.autoTypingHotkeysEnabled()) return () => {};
		const layer =
			this.chordLayers.get(modifiers) || this.armChordLayer(modifiers);
		clearTimeout(layer.timer);
		const own = layer.guards.get(keyNamed(chordKey));
		if (own) globalShortcut.unregister(own);
		return () => {
			if (own) globalShortcut.register(own, swallow);
			this.lingerChordLayer(modifiers, layer);
		};
	}

	armChordLayer(modifiers) {
		const guards = new Map();
		for (const key of this.settingsManager.get("hotkeys.typing") || []) {
			if (!takesGuards(key)) continue;
			const accelerator = `${modifiers}+${this.acceleratorFor(key)}`;
			if (globalShortcut.isRegistered(accelerator)) continue;
			if (globalShortcut.register(accelerator, swallow)) {
				guards.set(String(key).toLowerCase(), accelerator);
			}
		}
		const layer = { guards, timer: null };
		this.chordLayers.set(modifiers, layer);
		return layer;
	}

	lingerChordLayer(modifiers, layer) {
		const due = Date.now() + CHORD_GUARD_MS;
		layer.timer = setTimeout(() => {
			const loopWasBlocked = Date.now() - due > CHORD_GUARD_MS / 2;
			if (loopWasBlocked) this.lingerChordLayer(modifiers, layer);
			else this.disarmChordLayer(modifiers);
		}, CHORD_GUARD_MS);
	}

	disarmChordLayer(modifiers) {
		const layer = this.chordLayers.get(modifiers);
		if (!layer) return;
		clearTimeout(layer.timer);
		layer.guards.forEach((accelerator) =>
			globalShortcut.unregister(accelerator),
		);
		this.chordLayers.delete(modifiers);
	}

	disarmChordLayers() {
		[...this.chordLayers.keys()].forEach((modifiers) =>
			this.disarmChordLayer(modifiers),
		);
	}

	registerAutoTypingHotkeys() {
		const hotkeys = this.settingsManager.get("hotkeys.typing");
		hotkeys.forEach((letter) => this.registerKey(letter));
	}

	unregisterAutoTypingHotkeys() {
		const hotkeys = this.settingsManager.get("hotkeys.typing");
		hotkeys.forEach((letter) => this.unregisterKey(letter));
		this.disarmChordLayers();
	}

	autoTypingHotkeysEnabled() {
		if (!this.remoteConnected) return true;
		return this.settingsManager.get("typingHotkeysOffWithRemote") !== true;
	}

	setRemoteConnected(connected) {
		this.remoteConnected = !!connected;
		if (!state.isActive) return;
		if (this.autoTypingHotkeysEnabled()) this.registerAutoTypingHotkeys();
		else this.unregisterAutoTypingHotkeys();
	}

	autoTypingHotkeysFor(ch) {
		if (!this.autoTypingHotkeysEnabled()) return [];
		if (typeof ch !== "string" || !ch) return [];
		const hotkeys = this.settingsManager.get("hotkeys.typing") || [];
		const lower = ch.toLowerCase();
		return hotkeys.filter((k) => String(k).toLowerCase() === lower);
	}

	releaseAutoTypingHotkeysFor(ch) {
		const keys = this.autoTypingHotkeysFor(ch);
		keys.forEach((letter) => this.unregisterKey(letter));
		return keys;
	}

	restoreAutoTypingHotkeys(keys) {
		if (!state.isActive) return;
		(keys || []).forEach((letter) => this.registerKey(letter));
	}

	registerKey(letter) {
		if (!this.autoTypingHotkeysEnabled()) return;
		const accelerator = this.acceleratorFor(letter);
		if (!accelerator || globalShortcut.isRegistered(accelerator)) return;
		globalShortcut.register(accelerator, () => this.handleKey(letter));
	}

	registerEscapeForAutoRun() {
		if (!globalShortcut.isRegistered("Escape")) {
			globalShortcut.register("Escape", () => {
				state.send("stop-auto-run");
			});
		}
	}

	registerConfirmPopup(callback, onPaste = null) {
		if (!state.isActive) return;
		if (onPaste) this.registerPasteKey(onPaste);
		this.confirmCallback = callback;
		this.holdConfirmKey();
	}

	unregisterConfirmPopup() {
		this.unregisterPasteKey();
		this.confirmCallback = null;
		if (!this.confirmOverride) this.releaseConfirmKey();
	}

	setConfirmOverride(callback) {
		this.confirmOverride = callback;
		if (callback) this.holdConfirmKey();
		else if (!this.confirmCallback) this.releaseConfirmKey();
	}

	holdConfirmKey() {
		const accelerator = this.settingsManager.get("hotkeys.confirmPopup");
		if (!accelerator) return;
		this.confirmPopupKey = accelerator;
		if (globalShortcut.isRegistered(accelerator)) return;
		const pressed = () => {
			const run = this.confirmOverride || this.confirmCallback;
			if (run) run();
		};
		if (!globalShortcut.register(accelerator, pressed)) {
			console.warn(`[LEO] hotkey unavailable: ${accelerator}`);
		}
	}

	releaseConfirmKey() {
		if (!this.confirmPopupKey) return;
		globalShortcut.unregister(this.confirmPopupKey);
		this.confirmPopupKey = null;
	}

	registerPasteKey(callback) {
		const accelerator = isMacOS(this.settingsManager)
			? "Command+V"
			: "Control+V";
		const modifiers = guardedChordModifiers(accelerator);
		const layer = modifiers && this.chordLayers.get(modifiers);
		const guard = layer && layer.guards.get("v");
		if (guard) {
			layer.guards.delete("v");
			globalShortcut.unregister(guard);
		}
		this.pasteKey = accelerator;
		if (globalShortcut.isRegistered(accelerator)) return;
		const registered = globalShortcut.register(accelerator, () => {
			if (modifiers && this.chordLayers.has(modifiers)) return;
			callback();
		});
		if (!registered) console.warn(`[LEO] hotkey unavailable: ${accelerator}`);
	}

	unregisterPasteKey() {
		if (!this.pasteKey) return;
		globalShortcut.unregister(this.pasteKey);
		this.pasteKey = null;
	}

	unregisterEscape() {
		if (globalShortcut.isRegistered("Escape")) {
			globalShortcut.unregister("Escape");
		}
	}

	unregisterKey(letter) {
		const accelerator = this.acceleratorFor(letter);
		if (accelerator) globalShortcut.unregister(accelerator);
	}

	unregisterAll() {
		globalShortcut.unregisterAll();
		this.confirmPopupKey = null;
		this.pasteKey = null;
		this.chordLayers.forEach((layer) => clearTimeout(layer.timer));
		this.chordLayers.clear();
	}
}

module.exports = HotkeyManager;
