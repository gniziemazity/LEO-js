const BLOCK_ID = Symbol("blockId");
let nextBlockId = 1;

function blockId(block) {
	if (!block[BLOCK_ID]) {
		Object.defineProperty(block, BLOCK_ID, { value: nextBlockId++ });
	}
	return block[BLOCK_ID];
}

function cloneBlock(block) {
	if (block === null || typeof block !== "object") return block;
	const copy = {};
	for (const key of Object.keys(block)) {
		const value = block[key];
		copy[key] =
			value !== null && typeof value === "object"
				? JSON.parse(JSON.stringify(value))
				: value;
	}
	Object.defineProperty(copy, BLOCK_ID, { value: blockId(block) });
	return copy;
}

function clone(blocks) {
	return Array.isArray(blocks) ? blocks.map(cloneBlock) : blocks;
}

class UndoManager {
	constructor(lessonManager, uiManager = null) {
		this.lessonManager = lessonManager;
		this.uiManager = uiManager;
		this.undoStack = [];
		this.redoStack = [];
		this.maxStackSize = 100;
		this.isUndoing = false;
		this.isRedoing = false;
	}

	saveState(actionType = "unknown") {
		if (this.isUndoing || this.isRedoing) {
			return;
		}

		const state = { ...this._snapshot(), actionType };

		this.undoStack.push(state);

		if (this.undoStack.length > this.maxStackSize) {
			this.undoStack.shift();
		}

		this.redoStack = [];
	}

	undo() {
		return this.step(this.undoStack, this.redoStack, "isUndoing");
	}

	redo() {
		return this.step(this.redoStack, this.undoStack, "isRedoing");
	}

	step(from, to, flag) {
		if (from.length === 0) {
			return false;
		}

		this[flag] = true;

		to.push(this._snapshot());

		const target = from.pop();

		this.lessonManager.data = clone(target.data);
		if (this.uiManager) this.uiManager.restoreSelection(target.selection);
		this.lessonManager.markAsChanged();

		this[flag] = false;
		return true;
	}

	_snapshot() {
		return {
			data: clone(this.lessonManager.getAllBlocks()),
			selection: this.uiManager ? this.uiManager.getSelection() : null,
			timestamp: Date.now(),
		};
	}

	clear() {
		this.undoStack = [];
		this.redoStack = [];
	}
}

module.exports = UndoManager;
module.exports.blockId = blockId;
