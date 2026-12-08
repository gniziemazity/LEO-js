const { broadcastServer, hotkeyManager } = require("./context");
const state = require("./state");
const {
	floatState,
	_questionFloat,
	animateQuestionWindowOnScreen,
} = require("./floating-window-manager");

let asking = false;

function questionAwaitingShow() {
	return (
		asking &&
		floatState.questionWindowIsLesson &&
		!floatState.questionShown &&
		_questionFloat.isAlive()
	);
}

function beginQuestion(pauses) {
	asking = true;
	if (pauses) state.pause("question");
	else state.unpause("question");
}

function showQuestion(animate) {
	floatState.questionShown = true;
	hotkeyManager.unregisterConfirmPopup();
	if (animate) animateQuestionWindowOnScreen();
	broadcastServer.broadcastQuestionShown();
	state.send("question-shown");
}

function armQuestionShow() {
	hotkeyManager.registerConfirmPopup(() => {
		if (questionAwaitingShow()) showQuestion(true);
	});
}

function rearmQuestionShow() {
	if (questionAwaitingShow()) armQuestionShow();
}

function endQuestion() {
	asking = false;
	state.unpause("question");
	hotkeyManager.unregisterConfirmPopup();
}

module.exports = {
	questionAwaitingShow,
	beginQuestion,
	showQuestion,
	armQuestionShow,
	rearmQuestionShow,
	endQuestion,
};
