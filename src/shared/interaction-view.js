(function (root) {
	const TEACHER_ID = 0;
	const SOMEONE_ID = -1;
	const DONE_LABEL = "Done";
	const ASKED_BY_LABEL = "Asked by";
	const STUDENT_LABEL = "Student";
	const TEACHER_ASKER = "teacher";
	const SOMEONE = "Someone";
	const MAX_STUDENT_ID = 9999;

	function isQuestion(type) {
		return type === "student-question";
	}

	function interactionTitle(type) {
		return isQuestion(type) ? "❓ Question" : "🤝 Who needs help?";
	}

	function waitingTitle(type, name, questionText) {
		if (!isQuestion(type)) return `🤝 Helping ${name}`;
		if (name === null) return questionText || interactionTitle(type);
		return `❓ ${name}${questionText ? ": " + questionText : ""}`;
	}

	function isTeacher(participant) {
		return participant === TEACHER_ID;
	}

	function celebratesAnswer(answeredBy) {
		return answeredBy != null && !isTeacher(answeredBy);
	}

	function participantId(idx) {
		if (idx === TEACHER_ASKER) return TEACHER_ID;
		if (idx === SOMEONE) return SOMEONE_ID;
		return idx + 1;
	}

	function answererId(idx) {
		return idx === TEACHER_ASKER ||
			idx === SOMEONE ||
			(idx != null && idx >= 0)
			? participantId(idx)
			: null;
	}

	function waitingName(idx, students) {
		if (idx === TEACHER_ASKER) return null;
		if (idx === SOMEONE) return SOMEONE;
		return students[idx] ?? "";
	}

	function sortedStudentIndexes(students) {
		return students
			.map((_, idx) => idx)
			.filter((idx) => students[idx] != null)
			.sort((a, b) =>
				String(students[a]).localeCompare(String(students[b]), undefined, {
					sensitivity: "base",
				}),
			);
	}

	function studentCount(students) {
		return sortedStudentIndexes(students || []).length;
	}

	function isStudentId(n) {
		return Number.isInteger(n) && n >= 1 && n <= MAX_STUDENT_ID;
	}

	function idsWhere(ids, keep) {
		return Array.isArray(ids)
			? [...new Set(ids.filter(keep))].sort((a, b) => a - b)
			: [];
	}

	function parseStudentId(text) {
		const s = String(text == null ? "" : text).trim();
		if (!/^\d{1,4}$/.test(s)) return null;
		const id = Number(s);
		return isStudentId(id) ? id : null;
	}

	function rosterIds(ids, students) {
		return idsWhere(ids, (id) => isStudentId(id) && students[id - 1] != null);
	}

	function presentIndexes(students, present) {
		const order = sortedStudentIndexes(students);
		if (!present) return order;
		const ids = new Set(present);
		return order.filter((idx) => ids.has(participantId(idx)));
	}

	function pollCounts(optionCount, answers) {
		const counts = Array(optionCount).fill(0);
		for (const [, idx] of answers) {
			if (idx >= 0 && idx < optionCount) counts[idx]++;
		}
		return counts;
	}

	function pollLogEntry(question, options, answers, correct) {
		const byLabel = Object.fromEntries(options.map((o) => [o.label, []]));
		for (const [id, idx] of answers) byLabel[options[idx].label].push(id);
		const entry = {
			poll: question,
			options: options.map((o) =>
				o.text ? `${o.label} ${o.text}` : o.label,
			),
			answers: byLabel,
		};
		if (typeof correct === "boolean") entry.correct = correct;
		return entry;
	}

	function askerChoices(students, teacherName, present = null) {
		return [
			{ value: TEACHER_ASKER, label: teacherName },
			...presentIndexes(students, present).map((idx) => ({
				value: String(idx),
				label: String(students[idx]),
			})),
		];
	}

	function askerFromValue(value) {
		const idx = Number(value);
		return value !== "" && Number.isInteger(idx) && idx >= 0
			? idx
			: TEACHER_ASKER;
	}

	function questionLogEntry({
		studentName,
		questionText,
		answeredBy,
		openedAt,
		closedAt,
	}) {
		const teacherAsked = isTeacher(studentName);
		const fields = teacherAsked ? {} : { asked_by: studentName };
		if (questionText) fields.info = questionText;
		fields.answered_by = answeredBy ?? null;
		if (openedAt) fields.timestamp = openedAt;
		if (closedAt) fields.closed_at = closedAt;
		return [teacherAsked ? "teacher-question" : "student-question", fields];
	}

	function fillAskerRow(row, choices, onChange) {
		row.innerHTML = "";
		const label = document.createElement("label");
		label.className = "asker-label";
		label.textContent = ASKED_BY_LABEL;
		const select = document.createElement("select");
		select.className = "asker-select";
		for (const choice of choices) {
			const option = document.createElement("option");
			option.value = choice.value;
			option.textContent = choice.label;
			select.appendChild(option);
		}
		if (onChange)
			select.onchange = () => onChange(askerFromValue(select.value));
		label.appendChild(select);
		row.appendChild(label);
		if (choices.length < 2) row.style.display = "none";
		return select;
	}

	const INTERACTION_BG = {
		question: "rgb(255, 224, 178)",
		help: "rgb(200, 230, 201)",
	};
	const QUESTION_BG = "var(--clr-question-bg)";

	function interactionBgVar(type, asker) {
		if (!isQuestion(type)) return "var(--clr-help-bg)";
		return asker === TEACHER_ASKER ? QUESTION_BG : "var(--clr-ask-bg)";
	}

	function interactionBgColor(type) {
		return isQuestion(type) ? INTERACTION_BG.question : INTERACTION_BG.help;
	}

	const api = {
		DONE_LABEL,
		STUDENT_LABEL,
		TEACHER_ASKER,
		SOMEONE,
		SOMEONE_ID,
		isQuestion,
		interactionTitle,
		waitingTitle,
		isTeacher,
		celebratesAnswer,
		participantId,
		answererId,
		waitingName,
		MAX_STUDENT_ID,
		sortedStudentIndexes,
		studentCount,
		isStudentId,
		idsWhere,
		parseStudentId,
		rosterIds,
		presentIndexes,
		pollCounts,
		pollLogEntry,
		askerChoices,
		askerFromValue,
		questionLogEntry,
		fillAskerRow,
		INTERACTION_BG,
		QUESTION_BG,
		interactionBgVar,
		interactionBgColor,
	};

	if (typeof module !== "undefined" && module.exports) {
		module.exports = api;
	}
	root.InteractionView = api;
})(typeof window !== "undefined" ? window : this);
