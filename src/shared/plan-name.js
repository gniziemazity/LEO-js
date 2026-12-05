const path = require("path");

const PLAN_EXT_RE = /\.(leo|json)$/i;

function planName(file) {
	return path.basename(file).replace(PLAN_EXT_RE, "");
}

function buildWindowTitle(fileName, studentCount, hasUnsaved, courseName) {
	const baseTitle = "LEO";
	const parts = [];
	if (courseName && courseName.trim() !== "") parts.push(courseName.trim());
	if (fileName && fileName.trim() !== "") parts.push(planName(fileName));
	if (parts.length === 0) return baseTitle;
	let title = `${baseTitle} - ${parts.join(" / ")}`;
	if (studentCount !== null && studentCount !== undefined)
		title += ` [${studentCount} students]`;
	if (hasUnsaved) title += " *";
	return title;
}

module.exports = { PLAN_EXT_RE, planName, buildWindowTitle };
