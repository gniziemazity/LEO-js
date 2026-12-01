const {
	getBlockType,
	stripBlockPrefix,
	blockArgument,
} = require("../shared/blocks");
const { goToDisplayName } = require("../shared/go-to-target");

function stepToLogEvents(step) {
	if (!step) return [];
	if (step.blockType === "go-to") {
		const out = [];
		const switchTo = step.excerpt && step.excerpt.switchTo;
		if (switchTo) out.push({ move_to: switchTo });
		out.push({ move_to: step.target || "MAIN" });
		return out;
	}
	const raw = String(step.text || "");
	if (getBlockType(raw) === "snippet") {
		return [{ code_insert: stripBlockPrefix(raw) }];
	}
	return [];
}

function stepToNoteEvent(step) {
	if (!step || step.type !== "block" || step.fromStart) return null;
	if (step.blockType === "go-to") {
		const note = String(step.note || "").trim();
		const where = `Go to ${goToDisplayName(step.target || "MAIN")}`;
		return { note: note ? `${where}: ${note}` : where, note_kind: "go-to" };
	}
	if (step.blockType) return null;
	const raw = String(step.text || "");
	const kind = getBlockType(raw);
	if (kind === "image" || kind === "web") {
		const name = blockArgument(raw);
		if (!name) return null;
		const note = { note: name, note_kind: kind };
		if (step.pin) note.pin = true;
		return note;
	}
	if (kind !== "note" && kind !== "question") return null;
	const body = stripBlockPrefix(raw).trim();
	return body ? { note: body, note_kind: kind } : null;
}

function buildArtificialLogEvents(executionSteps) {
	const KEYS_PER_MINUTE = 70;
	const intervalMs = Math.round(60000 / KEYS_PER_MINUTE);
	const startTime = Date.now();
	const events = [];

	executionSteps.forEach((step, i) => {
		const t = startTime + i * intervalMs;
		if (step.type === "char") {
			events.push({ timestamp: t, char: step.char });
		} else if (step.type === "anchor") {
			events.push({ timestamp: t, anchor: step.value });
		} else if (step.type === "block") {
			const note = stepToNoteEvent(step);
			if (note) events.push({ timestamp: t, ...note });
			for (const e of stepToLogEvents(step))
				events.push({ timestamp: t, ...e });
		}
	});

	return events;
}

module.exports = { buildArtificialLogEvents, stepToLogEvents, stepToNoteEvent };
