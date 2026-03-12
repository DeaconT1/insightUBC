import JSZip from "jszip";

const YEAR_OVERALL = 1900;

export type Offering = {
	offeringId: string;
	course: string;
	title: string;
	professor: string;
	subject: string;
	section: string;
	sectionYear: number;
	sourceYear: number;
	avg: number;
	pass: number;
	fail: number;
	audit: number;
};

type ParsedCourseFile = { ok: true; offerings: Offering[] } | { ok: false };

function isPlainObject(x: unknown): x is Record<string, unknown> {
	return typeof x === "object" && x !== null && !Array.isArray(x);
}

function readString(x: unknown): string | null {
	if (typeof x === "string") return x;
	if (typeof x === "number") return String(x);
	return null;
}

function readFiniteNumber(x: unknown): number | null {
	return typeof x === "number" && Number.isFinite(x) ? x : null;
}

function parseIntegerString(raw: string): number | null {
	const trimmed = raw.trim();
	if (!/^-?\d+$/.test(trimmed)) return null;
	const value = Number(trimmed);
	return Number.isFinite(value) && Number.isInteger(value) ? value : null;
}

export function listCourseFiles(zip: JSZip): string[] {
	return Object.keys(zip.files).filter(
		(entryName) => entryName.startsWith("courses/") && !zip.files[entryName].dir && entryName.split("/").length === 2
	);
}

function tryExtractOffering(x: unknown): Offering | null {
	if (!isPlainObject(x)) return null;

	const offeringId = readString(x.id);
	const course = readString(x.Course);
	const title = readString(x.Title);
	const professor = readString(x.Professor);
	const subject = readString(x.Subject);
	const section = readString(x.Section);
	const yearStr = readString(x.Year);
	const avg = readFiniteNumber(x.Avg);
	const pass = readFiniteNumber(x.Pass);
	const fail = readFiniteNumber(x.Fail);
	const audit = readFiniteNumber(x.Audit);

	if (offeringId === null || course === null || title === null || professor === null) return null;
	if (subject === null || section === null || yearStr === null) return null;
	if (avg === null || pass === null || fail === null || audit === null) return null;

	let sourceYear = 0;
	let sectionYear = 0;
	if (section === "overall") {
		sectionYear = YEAR_OVERALL;
		const parsedYear = parseIntegerString(yearStr);
		sourceYear = parsedYear === null ? YEAR_OVERALL : parsedYear;
	} else {
		const parsedYear = parseIntegerString(yearStr);
		if (parsedYear === null) return null;
		sourceYear = parsedYear;
		sectionYear = parsedYear;
	}

	return { offeringId, course, title, professor, subject, section, sectionYear, sourceYear, avg, pass, fail, audit };
}

export async function parseCourseFile(zip: JSZip, entryName: string): Promise<ParsedCourseFile> {
	const file = zip.file(entryName);
	if (!file) return { ok: false };

	try {
		const parsed = JSON.parse(await file.async("string"));
		if (!isPlainObject(parsed) || !Array.isArray(parsed.result)) return { ok: false };

		const offerings: Offering[] = [];
		for (const raw of parsed.result) {
			const offering = tryExtractOffering(raw);
			if (offering) offerings.push(offering);
		}
		return { ok: true, offerings };
	} catch {
		return { ok: false };
	}
}

export function courseIdOf(offering: Offering): string {
	return `${offering.subject}${offering.course}`;
}
