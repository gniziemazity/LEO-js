"use strict";

function installCollapse({
	host,
	className,
	toggleEl,
	glyphEl = toggleEl,
	storageKey,
	what,
	glyphs = ["▾", "▸"],
	collapsedByDefault = false,
	legacyShownKey = null,
}) {
	const set = (collapsed, persist = true) => {
		host.classList.toggle(className, collapsed);
		glyphEl.textContent = collapsed ? glyphs[1] : glyphs[0];
		toggleEl.title = `${collapsed ? "Expand" : "Collapse"} ${what}`;
		if (persist) lsSet(storageKey, collapsed ? "on" : "off");
	};
	toggleEl.classList.add("pane-fold");
	toggleEl.addEventListener("click", (e) => {
		const control = e.target.closest("button, a, input, select, label");
		if (control && control !== toggleEl && control !== glyphEl) return;
		set(!host.classList.contains(className));
	});
	let stored = lsGet(storageKey);
	const legacy = legacyShownKey && lsGet(legacyShownKey);
	if (legacy) {
		if (stored == null) stored = legacy === "off" ? "on" : "off";
		try {
			localStorage.removeItem(legacyShownKey);
		} catch (e) {}
	}
	set(
		stored == null ? collapsedByDefault : stored === "on" || stored === "1",
		!!legacy,
	);
	return set;
}
