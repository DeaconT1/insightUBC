// src/services/DatasetService.ts
import crypto from "crypto";

import type { DiskStore } from "../storage/DiskStore";
import { emptyCourseOfferingsStats, type CourseOfferingRow, type DatasetKind, type UploadJob } from "../storage/schema";
import { validateZipAndRootCoursesDir, type ZipReader } from "../domain/datasets/validate";

export interface CreateUploadResponse {
	id: string;
	status: "processing";
	kind: DatasetKind;
	message: "Dataset accepted for processing";
}

const ID_RANDOM_BYTES = 6;

const MESSAGE_ACCEPTED = "Dataset accepted for processing" as const;
const MESSAGE_PROCESSING = "Processing in progress" as const;
const MESSAGE_COMPLETE = "Dataset processing complete" as const;

const YEAR_OVERALL = 1900;

type Offering = {
	offeringId: string;
	course: string;
	title: string;
	professor: string;
	subject: string;
	section: string;
	year: number;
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
	return typeof x === "string" ? x : null;
}

function readNumber(x: unknown): number | null {
	return typeof x === "number" && Number.isFinite(x) ? x : null;
}

function parseYear(yearStr: string, section: string): number | null {
	if (section === "overall") return YEAR_OVERALL;
	const n = Number(yearStr);
	return Number.isFinite(n) ? n : null;
}

function courseIdOf(o: Offering): string {
	return `${o.subject}${o.course}`;
}

function listCourseFiles(zip: ZipReader): string[] {
	return zip.listEntryNames().filter((n) => n.startsWith("courses/") && !n.endsWith("/"));
}

function tryReadUtf8(zip: ZipReader, entryName: string): string | null {
	try {
		return zip.readFile(entryName).toString("utf8");
	} catch {
		return null;
	}
}

function tryParseJson(text: string): unknown | null {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

function tryExtractOffering(x: unknown): Offering | null {
	if (!isPlainObject(x)) return null;

	const offeringId = readString(x.id);
	const course = readString(x.Course);
	const title = readString(x.Title);
	const professor = readString(x.Professor); // 允许空字符串，但必须是 string
	const subject = readString(x.Subject);
	const section = readString(x.Section);
	const yearStr = readString(x.Year);

	const avg = readNumber(x.Avg);
	const pass = readNumber(x.Pass);
	const fail = readNumber(x.Fail);
	const audit = readNumber(x.Audit);

	if (!offeringId || !course || !title || professor === null || !subject || !section || !yearStr) return null;
	if (avg === null || pass === null || fail === null || audit === null) return null;

	const year = parseYear(yearStr, section);
	if (year === null) return null;

	return { offeringId, course, title, professor, subject, section, year, avg, pass, fail, audit };
}

function parseCourseFile(zip: ZipReader, entryName: string): ParsedCourseFile {
	const text = tryReadUtf8(zip, entryName);
	if (text === null) return { ok: false };

	const parsed = tryParseJson(text);
	if (parsed === null || !isPlainObject(parsed)) return { ok: false };

	const result = (parsed as Record<string, unknown>).result;
	if (!Array.isArray(result)) return { ok: false };

	const offerings: Offering[] = [];
	for (const raw of result) {
		const o = tryExtractOffering(raw);
		if (o) offerings.push(o);
	}

	return { ok: true, offerings };
}

function applyStats(
	stats: UploadJob["stats"],
	seenCourseIds: Set<string>,
	seenSectionIds: Set<string>,
	o: Offering
): void {
	stats.courses_seen += 1;
	stats.sections_seen += 1;

	const cid = courseIdOf(o);
	if (!seenCourseIds.has(cid)) {
		seenCourseIds.add(cid);
		stats.courses_added += 1;
	}

	if (!seenSectionIds.has(o.offeringId)) {
		seenSectionIds.add(o.offeringId);
		stats.sections_added += 1;
	}
}

function toRow(o: Offering): CourseOfferingRow {
	return {
		dept: o.subject,
		code: o.course,
		title: o.title,
		instructor: o.professor,
		year: o.year,
		avg: o.avg,
		pass: o.pass,
		fail: o.fail,
		audit: o.audit,
	};
}

export class DatasetService {
	public constructor(private readonly store: DiskStore) {}

	public async createUpload(kind: DatasetKind, archive: Buffer): Promise<CreateUploadResponse> {
		const id = `upload_${crypto.randomBytes(ID_RANDOM_BYTES).toString("hex")}`;
		const now = Date.now();

		const job: UploadJob = {
			id,
			status: "processing",
			kind,
			stats: emptyCourseOfferingsStats(),
			message: MESSAGE_PROCESSING,
			createdAt: now,
			updatedAt: now,
		};

		await this.store.putUpload(job);

		setImmediate(() => {
			void this.processUpload(job, archive).catch(() => {
				// swallow
			});
		});

		return { id, status: "processing", kind, message: MESSAGE_ACCEPTED };
	}

	public async getUpload(id: string): Promise<UploadJob | undefined> {
		return this.store.getUpload(id);
	}

	private async processUpload(job: UploadJob, archive: Buffer): Promise<void> {
		const checked = validateZipAndRootCoursesDir(archive);
		if (!checked.ok) {
			await this.markFailed(job, checked.message);
			return;
		}

		const { stats, rows } = this.computeStatsAndRows(checked.zip);

		// ✅ 关键：让 Search 能查到真实数据
		await this.store.replaceAllOfferings(rows);

		await this.markCompleted(job, stats);
	}

	private computeStatsAndRows(zip: ZipReader): { stats: UploadJob["stats"]; rows: CourseOfferingRow[] } {
		const files = listCourseFiles(zip);

		const stats = emptyCourseOfferingsStats();
		stats.files_total = files.length;

		const rows: CourseOfferingRow[] = [];
		const seenCourseIds = new Set<string>();
		const seenSectionIds = new Set<string>();

		for (const name of files) {
			const parsed = parseCourseFile(zip, name);
			if (!parsed.ok) {
				stats.files_skipped += 1;
				continue;
			}

			stats.files_processed += 1;

			for (const o of parsed.offerings) {
				applyStats(stats, seenCourseIds, seenSectionIds, o);
				rows.push(toRow(o));
			}
		}

		stats.courses_modified = 0;
		stats.sections_modified = 0;

		return { stats, rows };
	}

	private async markFailed(job: UploadJob, message: UploadJob["message"]): Promise<void> {
		const now = Date.now();
		await this.store.putUpload({ ...job, status: "failed", message, updatedAt: now });
	}

	private async markCompleted(job: UploadJob, stats: UploadJob["stats"]): Promise<void> {
		const now = Date.now();
		await this.store.putUpload({ ...job, status: "completed", stats, message: MESSAGE_COMPLETE, updatedAt: now });
	}
}
