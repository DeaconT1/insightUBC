// src/services/DatasetService.ts
import crypto from "crypto";

import type { CourseService } from "./CourseService";
import type { SectionService } from "./SectionService";
import type { DiskStore } from "../storage/DiskStore";
import type { CourseOfferingRow, StoredCourse, StoredSectionsByCourse } from "../storage/schema";
import { emptyCourseOfferingsStats, type DatasetKind, type UploadJob } from "../storage/schema";
import JSZip from "jszip";
import { validateZipAndRootCoursesDir } from "../domain/datasets/validate";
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
const MESSAGE_FAILED_ZIP = "Data is not in a valid zip format" as const;

const YEAR_OVERALL = 1900;

type Offering = {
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
	return typeof x === "string" ? x : null;
}

function readFiniteNumber(x: unknown): number | null {
	return typeof x === "number" && Number.isFinite(x) ? x : null;
}

function parseYearAsInteger(yearStr: string): number | null {
	const n = Number(yearStr);
	if (!Number.isFinite(n) || !Number.isInteger(n)) return null;
	return n;
}

function listCourseFiles(zip: JSZip): string[] {
	// 过滤出在 courses/ 目录下且不是文件夹的真实文件
	return Object.keys(zip.files).filter((n) => n.startsWith("courses/") && !zip.files[n].dir);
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

	const sourceYear = parseYearAsInteger(yearStr);
	if (sourceYear === null) return null;

	const sectionYear = section === "overall" ? YEAR_OVERALL : sourceYear;
	return { offeringId, course, title, professor, subject, section, sectionYear, sourceYear, avg, pass, fail, audit };
}

async function parseCourseFile(zip: JSZip, entryName: string): Promise<ParsedCourseFile> {
	const file = zip.file(entryName);
	if (!file) return { ok: false };

	try {
		// 使用 JSZip 异步读取文件内容，安全不卡死
		const text = await file.async("string");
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
	} catch {
		return { ok: false };
	}
}

function courseIdOf(o: Offering): string {
	return `${o.subject}${o.course}`;
}

export class DatasetService {
	public constructor(
		private readonly store: DiskStore,
		private readonly courseService: CourseService,
		private readonly sectionService: SectionService
	) {}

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

		void this.processUpload(job, archive);

		return { id, status: "processing", kind, message: MESSAGE_ACCEPTED };
	}

	public async getUpload(id: string): Promise<UploadJob | undefined> {
		return this.store.getUpload(id);
	}

	private async processUpload(job: UploadJob, archive: Buffer): Promise<void> {
		try {
			// 这里加上了 await！
			const checked = await validateZipAndRootCoursesDir(archive);
			if (!checked.ok) {
				await this.markFailed(job, checked.message);
				return;
			}

			const stats = await this.processZipAndLoadResources(checked.zip);
			await this.markCompleted(job, stats);
		} catch {
			await this.markFailed(job, MESSAGE_FAILED_ZIP);
		}
	}

	private async processZipAndLoadResources(zip: JSZip): Promise<UploadJob["stats"]> {
		const files = listCourseFiles(zip);
		const stats = emptyCourseOfferingsStats();
		stats.files_total = files.length;

		// 这里加上了 await！
		const allOfferings = await this.collectOfferingsFromFiles(zip, files, stats);

		if (allOfferings.length === 0) {
			return stats;
		}
		const courseIdToTitle = this.computeMostRecentTitlePerCourse(allOfferings);

		await this.upsertCourses(allOfferings, courseIdToTitle, stats);
		await this.upsertSections(allOfferings, stats);

		await this.persistResourcesAndOfferings();

		return stats;
	}
	private async collectOfferingsFromFiles(zip: JSZip, files: string[], stats: UploadJob["stats"]): Promise<Offering[]> {
		const allOfferings: Offering[] = [];

		// 第一步：把所有的文件名，转换成一个个“解析任务 (Promise)”，但先不等待它们
		const parsingTasks = files.map(async (name) => parseCourseFile(zip, name));

		// 第二步：使用 Promise.all 让所有任务【同时开工】，并在这里等待它们【全部完成】
		const results = await Promise.all(parsingTasks);

		// 第三步：拿到所有结果后，再用普通的 for 循环去统计数量和合并数据 (这里全是内存操作，不需要 await)
		for (const parsed of results) {
			if (!parsed.ok) {
				stats.files_skipped += 1;
				continue;
			}
			stats.files_processed += 1;
			allOfferings.push(...parsed.offerings);
		}

		return allOfferings;
	}

	private computeMostRecentTitlePerCourse(offerings: Offering[]): Map<string, string> {
		const courseToLatest = new Map<string, { title: string; year: number }>();
		for (const o of offerings) {
			const cid = courseIdOf(o);
			const current = courseToLatest.get(cid);
			if (!current || o.sourceYear > current.year) {
				courseToLatest.set(cid, { title: o.title, year: o.sourceYear });
			}
		}
		const out = new Map<string, string>();
		for (const [cid, v] of courseToLatest) out.set(cid, v.title);
		return out;
	}

	private async upsertCourses(
		offerings: Offering[],
		courseIdToTitle: Map<string, string>,
		stats: UploadJob["stats"]
	): Promise<void> {
		const seen = new Set<string>();
		const tasks: Array<() => Promise<void>> = [];
		for (const o of offerings) {
			const cid = courseIdOf(o);
			if (seen.has(cid)) continue;
			seen.add(cid);
			const title = courseIdToTitle.get(cid) ?? o.title;
			const payload = { code: o.course, title, dept: o.subject };
			tasks.push(async () => {
				stats.courses_seen += 1;
				const existing = await this.courseService.getCourse(cid);
				const { created } = await this.courseService.upsertCourse(cid, payload);
				if (created) {
					stats.courses_added += 1;
				} else {
					const codeChanged = existing?.code !== payload.code;
					const titleChanged = existing?.title !== payload.title;
					const deptChanged = existing?.dept !== payload.dept;
					if (codeChanged || titleChanged || deptChanged) {
						stats.courses_modified += 1;
					}
				}
			});
		}
		await Promise.all(tasks.map(async (t) => t()));
	}

	private async upsertSections(offerings: Offering[], stats: UploadJob["stats"]): Promise<void> {
		const seen = new Set<string>();
		const tasks = offerings
			.filter((o) => {
				const skey = `${courseIdOf(o)}:${o.offeringId}`;
				if (seen.has(skey)) return false;
				seen.add(skey);
				return true;
			})
			.map(async (o) => this.upsertOneSection(o, stats));
		await Promise.all(tasks);
	}

	private async upsertOneSection(o: Offering, stats: UploadJob["stats"]): Promise<void> {
		const cid = courseIdOf(o);
		const payload = {
			instructor: o.professor,
			year: o.sectionYear,
			avg: o.avg,
			pass: o.pass,
			fail: o.fail,
			audit: o.audit,
		};
		stats.sections_seen += 1;
		const existing = await this.sectionService.getSection(cid, o.offeringId);
		const { created } = await this.sectionService.upsertSection(cid, o.offeringId, payload);
		if (created) {
			stats.sections_added += 1;
		} else {
			const modified =
				existing?.instructor !== payload.instructor ||
				existing?.year !== payload.year ||
				existing?.avg !== payload.avg ||
				existing?.pass !== payload.pass ||
				existing?.fail !== payload.fail ||
				existing?.audit !== payload.audit;
			if (modified) {
				stats.sections_modified += 1;
			}
		}
	}

	private async persistResourcesAndOfferings(): Promise<void> {
		const { courses, sectionsByCourse, offerings } = await this.collectCurrentResources();
		await this.store.replaceAllCourses(courses);
		await this.store.replaceAllSectionsByCourse(sectionsByCourse);
		await this.store.replaceAllOfferings(offerings);
	}

	private async collectCurrentResources(): Promise<{
		courses: StoredCourse[];
		sectionsByCourse: StoredSectionsByCourse;
		offerings: CourseOfferingRow[];
	}> {
		const { items: courses } = await this.courseService.listCourses(Number.MAX_SAFE_INTEGER, 0);

		const sectionsByCourse: StoredSectionsByCourse = {};
		const offerings: CourseOfferingRow[] = [];
		const sectionResults = await Promise.all(
			courses.map(async (course) => this.sectionService.listSections(course.id, Number.MAX_SAFE_INTEGER, 0))
		);
		for (let i = 0; i < courses.length; i++) {
			const course = courses[i];
			const sections = sectionResults[i].items;
			sectionsByCourse[course.id] = sections.map((s) => ({ ...s }));

			for (const section of sections) {
				offerings.push({
					dept: course.dept,
					code: course.code,
					title: course.title,
					instructor: section.instructor,
					year: section.year,
					avg: section.avg,
					pass: section.pass,
					fail: section.fail,
					audit: section.audit,
				});
			}
		}

		return { courses: courses.map((c) => ({ ...c })), sectionsByCourse, offerings };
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
