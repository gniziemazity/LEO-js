"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

const InteractionView = require("../src/shared/interaction-view");
const LEOBroadcastServer = require("../src/main/websocket-server");
const { buildRemote } = require("./helpers/remote-dom.js");

const ROSTER = ["Ana", "Bo", "Cy", "Di"];
const CAPITALS = [
	{ label: "a)", text: "Paris" },
	{ label: "b)", text: "Rome" },
	{ label: "c)", text: "Oslo" },
];

function phone(present = [1, 2, 3]) {
	const ctx = buildRemote();
	ctx.api.setStudents(ROSTER);
	ctx.api.setPresent(present);
	return ctx;
}

const chips = (ctx) => ctx.nodes.plGrid.children.map((b) => b.textContent);
const chip = (ctx, start) =>
	ctx.nodes.plGrid.children.find((b) => b.textContent.startsWith(start));
const polls = (ctx) => ctx.sent.filter((m) => m.type === "poll-result");
const verdicts = (ctx) =>
	ctx.sent.filter((m) => m.type === "poll-closed").map((m) => m.data);
const shown = (ctx, id) => ctx.nodes[id].style.display !== "none";
const read = (...texts) => texts.map((text) => ({ text }));
const labels = (grid) => grid.children.map((b) => b.textContent);

test("every option is a round of its own, and a student who raises no card has no answer", () => {
	const ctx = phone();
	ctx.api.openPoll("Capital of France?", CAPITALS);
	assert.ok(ctx.nodes.pollOverlay.classList.contains("active"));
	assert.equal(ctx.nodes.plTitle.textContent, "Poll: Capital of France?");
	assert.equal(ctx.nodes.plPhoto.textContent, "📷 a)");
	assert.equal(ctx.nodes.plNext.textContent, "Next");
	assert.equal(ctx.nodes.plBack.style.display, "none");
	assert.deepEqual(chips(ctx), ["Ana", "Bo", "Cy"], "Di is absent");

	ctx.api.pollApplyReads(read("1", "https://example.org"));
	assert.equal(ctx.nodes.plStatus.textContent, "", "no count of the cards");
	assert.deepEqual(chips(ctx), ["Ana · a)", "Bo", "Cy"]);

	ctx.api.pollNext();
	assert.equal(ctx.nodes.plPhoto.textContent, "📷 b)");
	ctx.api.pollApplyReads(read("1", "2"));
	assert.deepEqual(
		chips(ctx),
		["Ana · a)", "Bo · b)", "Cy"],
		"a card still up from round a) stays a)",
	);

	ctx.api.pollNext();
	assert.equal(ctx.nodes.plPhoto.textContent, "📷 c)");
	assert.equal(ctx.nodes.plNext.textContent, "Results");
	ctx.api.pollNext();

	assert.deepEqual(polls(ctx), [
		{
			type: "poll-result",
			data: {
				question: "Capital of France?",
				options: CAPITALS,
				answers: [
					[1, 0],
					[2, 1],
				],
			},
		},
	]);
	assert.equal(ctx.nodes.plTitle.textContent, "Results: Capital of France?");
	assert.ok(!shown(ctx, "plGrid"), "no students on the results screen");
	assert.ok(!shown(ctx, "plPhoto") && !shown(ctx, "plNext"));
	assert.ok(shown(ctx, "plCorrect") && shown(ctx, "plIncorrect"));
	assert.ok(shown(ctx, "plBack"));

	ctx.api.pollVerdict(true);
	assert.deepEqual(verdicts(ctx), [{ correct: true }]);
	assert.ok(!ctx.nodes.pollOverlay.classList.contains("active"));
});

test("Back on the results screen reopens the last round, and Results sends again", () => {
	const ctx = phone();
	ctx.api.openPoll("q", CAPITALS.slice(0, 2));
	ctx.api.pollNext();
	ctx.api.pollNext();
	assert.equal(polls(ctx).length, 1);
	ctx.api.pollBack();
	assert.equal(ctx.nodes.plPhoto.textContent, "📷 b)");
	assert.ok(shown(ctx, "plGrid") && !shown(ctx, "plCorrect"));
	chip(ctx, "Cy").onclick();
	ctx.api.pollNext();
	assert.equal(polls(ctx).length, 2);
	assert.deepEqual(polls(ctx)[1].data.answers, [[3, 1]]);
	ctx.api.pollVerdict(false);
	assert.deepEqual(verdicts(ctx), [{ correct: false }]);
});

test("Back steps to the previous round for a correction", () => {
	const ctx = phone();
	ctx.api.openPoll("q", CAPITALS.slice(0, 2));
	ctx.api.pollApplyReads(read("1"));
	ctx.api.pollNext();
	assert.equal(ctx.nodes.plBack.style.display, "");
	ctx.api.pollBack();
	assert.equal(ctx.nodes.plPhoto.textContent, "📷 a)");
	assert.equal(ctx.nodes.plBack.style.display, "none");
	chip(ctx, "Bo").onclick();
	ctx.api.pollNext();
	ctx.api.pollNext();
	assert.equal(polls(ctx).length, 1);
	assert.deepEqual(polls(ctx)[0].data.answers, [
		[1, 0],
		[2, 0],
	]);
});

test("tapping a name toggles it for the current round only", () => {
	const ctx = phone();
	ctx.api.openPoll("q", CAPITALS);
	ctx.api.pollNext();
	chip(ctx, "Ana").onclick();
	assert.equal(chips(ctx)[0], "Ana · b)");
	chip(ctx, "Ana").onclick();
	assert.equal(chips(ctx)[0], "Ana");
});

const rounds = (ctx) =>
	ctx.sent.filter((m) => m.type === "poll-round").map((m) => m.data.index);

test("the question window is told which option is being asked", () => {
	const ctx = phone();
	ctx.api.openPoll("q", CAPITALS);
	assert.deepEqual(rounds(ctx), [0], "a) as soon as the poll opens");
	ctx.api.pollNext();
	ctx.api.pollNext();
	assert.deepEqual(rounds(ctx), [0, 1, 2]);
	ctx.api.pollBack();
	assert.deepEqual(rounds(ctx), [0, 1, 2, 1], "Back asks b) again");
	ctx.api.closeActiveOverlay();
	assert.deepEqual(
		rounds(ctx),
		[0, 1, 2, 1, null],
		"closed mid-poll: nothing is asked any more",
	);

	ctx.api.openPoll("q", CAPITALS);
	ctx.api.pollNext();
	ctx.api.pollNext();
	ctx.api.pollNext();
	ctx.api.closeActiveOverlay();
	assert.deepEqual(
		rounds(ctx).slice(5),
		[0, 1, 2],
		"closed on the results screen, the bars stay",
	);
});

test("poll-round from the phone is an option index or nothing", () => {
	const args = (data) => {
		const emitted = [];
		LEOBroadcastServer.prototype.handleClientMessage.call(
			{ emit: (...a) => emitted.push(a) },
			{ type: "poll-round", data },
		);
		return emitted[0];
	};
	assert.deepEqual(args({ index: 2 }), ["client-poll-round", 2]);
	for (const bad of [-1, 8, 1.5, "1", null, undefined]) {
		assert.deepEqual(args({ index: bad }), ["client-poll-round", null]);
	}
	assert.deepEqual(args({}), ["client-poll-round", null]);
});

test("without attendance the whole roster is listed", () => {
	const ctx = phone(null);
	ctx.api.openPoll("q", CAPITALS);
	assert.deepEqual(chips(ctx), ["Ana", "Bo", "Cy", "Di"]);
});

test("a planned question with options is a poll: 📷 alone, no names and no 🎲", () => {
	const ctx = phone();
	ctx.api.setAutoTypingActive(true);
	ctx.api.showQuestionOverlay("Ready?", ROSTER, null, null);
	assert.deepEqual(labels(ctx.nodes.qGrid), [
		"🎲",
		"Ana",
		"Bo",
		"Cy",
		"Teacher",
	]);

	ctx.api.showQuestionOverlay("Ready?", ROSTER, null, CAPITALS);
	assert.deepEqual(labels(ctx.nodes.qGrid), ["📷"]);
	ctx.nodes.qGrid.children[0].onclick();
	assert.equal(ctx.nodes.plTitle.textContent, "Poll: Ready?");
	assert.equal(ctx.nodes.plPhoto.textContent, "📷 a)");

	ctx.api.pollNext();
	ctx.api.pollNext();
	ctx.api.pollNext();
	ctx.api.pollVerdict(false);
	assert.deepEqual(verdicts(ctx), [{ correct: false }]);
	assert.ok(
		!ctx.nodes.questionOverlay.classList.contains("active"),
		"the verdict ends the question too",
	);
	assert.equal(
		ctx.sent.filter((m) => m.type === "student-answered").length,
		0,
		"nobody is picked as having answered",
	);
});

test("an improvised question gets 📷 when its text has options", () => {
	const ctx = phone();
	ctx.api.handleInteractionBtn("student-question");
	ctx.nodes.iQuestionInput.value = "Done with step 2?";
	ctx.api.interactionAsk();
	assert.ok(!labels(ctx.nodes.iGrid).includes("📷"));
	ctx.api.closeInteractionOverlay();

	ctx.api.handleInteractionBtn("student-question");
	ctx.nodes.iQuestionInput.value = "Which loop? a) for b) while";
	ctx.api.interactionAsk();
	assert.deepEqual(labels(ctx.nodes.iGrid), ["📷"], "no names and no 🎲");
	ctx.nodes.iGrid.children[0].onclick();
	assert.equal(ctx.nodes.plTitle.textContent, "Poll: Which loop?");
	assert.equal(ctx.nodes.plPhoto.textContent, "📷 a)");

	ctx.api.pollNext();
	ctx.api.pollNext();
	ctx.sent.length = 0;
	ctx.api.pollVerdict(true);
	assert.deepEqual(
		ctx.sent.map((m) => m.type),
		[
			"poll-closed",
			"close-student-interaction",
			"interaction-overlay-closed",
		],
		"the verdict reaches the host before the question is closed",
	);
	assert.equal(ctx.sent[1].data.answeredBy, null);
	assert.ok(!ctx.nodes.interactionOverlay.classList.contains("active"));
});

test("poll-closed from the phone is true only for a real true", () => {
	const args = (data) => {
		const emitted = [];
		LEOBroadcastServer.prototype.handleClientMessage.call(
			{ emit: (...a) => emitted.push(a) },
			{ type: "poll-closed", data },
		);
		return emitted[0];
	};
	assert.deepEqual(args({ correct: true }), ["client-poll-closed", true]);
	for (const bad of [{ correct: "true" }, { correct: 1 }, {}, null]) {
		assert.deepEqual(args(bad), ["client-poll-closed", false]);
	}
});

test("opened over the question, ✕ closes the poll and leaves the question", () => {
	const ctx = phone();
	ctx.api.setAutoTypingActive(true);
	ctx.api.showQuestionOverlay("q", ROSTER, null, CAPITALS);
	ctx.api.openPoll("q", CAPITALS);
	ctx.api.closeActiveOverlay();
	assert.ok(!ctx.nodes.pollOverlay.classList.contains("active"));
	assert.ok(ctx.nodes.questionOverlay.classList.contains("active"));
	assert.equal(polls(ctx).length, 0, "closing sends nothing");
});

test("poll-result from the phone is sanitized", () => {
	const emitted = [];
	LEOBroadcastServer.prototype.handleClientMessage.call(
		{ emit: (...a) => emitted.push(a) },
		{
			type: "poll-result",
			data: {
				question: "x".repeat(900),
				options: [
					{ label: "Yes", text: 5 },
					null,
					{ label: "c".repeat(50) },
				],
				answers: [[1, 0], [2, 7], ["3", 0], [4, 1.5], [5, 2], [1, 1], "x"],
			},
		},
	);
	const [type, question, options, answers] = emitted[0];
	assert.equal(type, "client-poll-result");
	assert.equal(question.length, 500);
	assert.deepEqual(options, [
		{ label: "Yes", text: "" },
		{ label: "", text: "" },
		{ label: "c".repeat(20), text: "" },
	]);
	assert.deepEqual(answers, [
		[1, 1],
		[5, 2],
	]);
});

test("the keylog entry groups the ids under each option", () => {
	const options = [
		{ label: "a)", text: "Paris" },
		{ label: "b)", text: "" },
	];
	const answers = [
		[1, 0],
		[2, 1],
		[4, 0],
	];
	assert.deepEqual(InteractionView.pollCounts(2, answers), [2, 1]);
	assert.deepEqual(
		InteractionView.pollLogEntry("Capital?", options, answers),
		{
			poll: "Capital?",
			options: ["a) Paris", "b)"],
			answers: { "a)": [1, 4], "b)": [2] },
		},
	);
	assert.equal(
		InteractionView.pollLogEntry("Capital?", options, answers, false).correct,
		false,
		"the verdict is kept when there was one",
	);
});
