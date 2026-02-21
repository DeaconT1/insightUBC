// src/services/DatasetService.ts
import crypto from "crypto";

import type { DiskStore } from "../storage/DiskStore";
import { emptyCourseOfferingsStats, type DatasetKind, type UploadJob } from "../storage/schema";
import { validateZipAndRootCoursesDir, type ZipReader } from "../domain/datasets/validate";

// POST /datasets 的 202 返回体（message 必须按 spec）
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
	professor: string; // 必须是 string（允许空字符串）
	subject: string;
	section: string;
	year: number; // integer
	avg: number; // finite number（允许小数）
	pass: number; // integer
	fail: number; // integer
	audit: number; // integer
};

type ParsedCourseFile = { ok: true; offerings: Offering[] } | { ok: false };

function isPlainObject(x: unknown): x is Record<string, unknown> {
	return typeof x === "object" && x !== null && !Array.isArray(x);
}

function readString(x: unknown): string | null {
	return typeof x === "string" ? x : null;
}

function readFiniteNumber(x: unknown): number | null {
	return typeof x === "number" && Number.isFinite(x) ? x : null;
}

function readFiniteInteger(x: unknown): number | null {
	return typeof x === "number" && Number.isFinite(x) && Number.isInteger(x) ? x : null;
}

function parseYear(yearStr: string, section: string): number | null {
	// section == "overall" 时 year 固定 1900
	if (section === "overall") return YEAR_OVERALL;

	// Year 是 string，必须能转成 integer number
	const n = Number(yearStr);
	if (!Number.isFinite(n) || !Number.isInteger(n)) return null;
	return n;
}

function listCourseFiles(zip: ZipReader): string[] {
	// courses/ 下的“文件”（非目录）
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

/**
 * record-level validation（决定是否处理）：
 * - 缺字段 / 类型不可转：return null（record 跳过）
 * - Professor 允许空字符串，但必须是 string
 * - Avg: number
 * - Pass/Fail/Audit: integer number（ECMA isInteger）
 * - Year: string -> integer number（overall 特例 1900）
 */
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
	const pass = readFiniteInteger(x.Pass);
	const fail = readFiniteInteger(x.Fail);
	const audit = readFiniteInteger(x.Audit);

	if (!offeringId || !course || !title || professor === null || !subject || !section || !yearStr) return null;
	if (avg === null || pass === null || fail === null || audit === null) return null;

	const year = parseYear(yearStr, section);
	if (year === null) return null;

	return { offeringId, course, title, professor, subject, section, year, avg, pass, fail, audit };
}

/**
 * file-level validation（决定文件是否 processed 或 skipped）：
 * - 不是合法 utf8 / 不是合法 JSON / 不是 object / 没 result array => ok:false（文件 skipped）
 * - 否则 ok:true，逐条抽取 offering（无效 record 自动跳过）
 */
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

function courseIdOf(o: Offering): string {
	// Courses: id = Subject + Course（区分大小写）
	return `${o.subject}${o.course}`;
}

function applyOfferingStats(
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

	// Sections: id = offeringId
	if (!seenSectionIds.has(o.offeringId)) {
		seenSectionIds.add(o.offeringId);
		stats.sections_added += 1;
	}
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
		// fatal validation 1&2 (zip format + root courses/)
		const checked = validateZipAndRootCoursesDir(archive);
		if (!checked.ok) {
			await this.markFailed(job, checked.message);
			return;
		}

		const stats = this.computeStats(checked.zip);
		await this.markCompleted(job, stats);
	}

	private computeStats(zip: ZipReader): UploadJob["stats"] {
		const files = listCourseFiles(zip);
		const stats = emptyCourseOfferingsStats();
		stats.files_total = files.length;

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
				applyOfferingStats(stats, seenCourseIds, seenSectionIds, o);
			}
		}

		// 若你尚未实现“与已有资源比对”的真实更新逻辑，这两个先保持 0
		stats.courses_modified = 0;
		stats.sections_modified = 0;

		return stats;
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
