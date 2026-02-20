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

const YEAR_OVERALL = 1900; // ✅ no-magic-numbers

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
	return `${o.subject}${o.course}`; // Subject + Course
}

function extractOfferingFields(x: Record<string, unknown>): {
	offeringId: string | null;
	course: string | null;
	title: string | null;
	professor: string | null;
	subject: string | null;
	section: string | null;
	yearStr: string | null;
	avg: number | null;
	pass: number | null;
	fail: number | null;
	audit: number | null;
} {
	return {
		offeringId: readString(x.id),
		course: readString(x.Course),
		title: readString(x.Title),
		professor: readString(x.Professor),
		subject: readString(x.Subject),
		section: readString(x.Section),
		yearStr: readString(x.Year),
		avg: readNumber(x.Avg),
		pass: readNumber(x.Pass),
		fail: readNumber(x.Fail),
		audit: readNumber(x.Audit),
	};
}

function buildOffering(f: ReturnType<typeof extractOfferingFields>): Offering | null {
	if (!f.offeringId || !f.course || !f.title || f.professor === null || !f.subject || !f.section || !f.yearStr) {
		return null;
	}
	if (f.avg === null || f.pass === null || f.fail === null || f.audit === null) return null;

	const year = parseYear(f.yearStr, f.section);
	if (year === null) return null;

	return {
		offeringId: f.offeringId,
		course: f.course,
		title: f.title,
		professor: f.professor,
		subject: f.subject,
		section: f.section,
		year,
		avg: f.avg,
		pass: f.pass,
		fail: f.fail,
		audit: f.audit,
	};
}

function tryExtractOffering(x: unknown): Offering | null {
	if (!isPlainObject(x)) return null;
	return buildOffering(extractOfferingFields(x));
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

		// ✅ 不用 queueMicrotask（容易抢在紧跟着的 GET 前把状态改掉）
		setImmediate(() => {
			void this.processUpload(job, archive).catch(() => {
				// 兜底：避免未处理的 rejection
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

		// 暂时没有“与磁盘上已存在资源对比”的逻辑，先保持 0（等你接入真实 courses/sections 存储后再算）
		stats.courses_modified = 0;
		stats.sections_modified = 0;

		return stats;
	}

	private async markFailed(job: UploadJob, message: UploadJob["message"]): Promise<void> {
		const now = Date.now();
		const failed: UploadJob = {
			...job,
			status: "failed",
			message,
			updatedAt: now,
		};
		await this.store.putUpload(failed);
	}

	private async markCompleted(job: UploadJob, stats: UploadJob["stats"]): Promise<void> {
		const now = Date.now();
		const completed: UploadJob = {
			...job,
			status: "completed",
			stats,
			message: MESSAGE_COMPLETE,
			updatedAt: now,
		};
		await this.store.putUpload(completed);
	}
}
