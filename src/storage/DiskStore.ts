// src/storage/DiskStore.ts
import * as fs from "fs/promises";
import path from "path";
import type { CourseOfferingRow, StoredCourse, StoredSectionsByCourse, UploadJob } from "./schema";

type UploadDb = Record<string, UploadJob>;

export class DiskStore {
	private readonly uploadsPath: string;
	private readonly offeringsPath: string;
	private readonly coursesPath: string;
	private readonly sectionsPath: string;

	private db: UploadDb = {};
	private offerings: CourseOfferingRow[] = [];
	private courses: StoredCourse[] = [];
	private sectionsByCourse: StoredSectionsByCourse = {};
	private initialized = false;

	public constructor(private readonly datadir: string) {
		this.uploadsPath = path.join(datadir, "uploads.json");
		this.offeringsPath = path.join(datadir, "offerings.json");
		this.coursesPath = path.join(datadir, "courses.json");
		this.sectionsPath = path.join(datadir, "sections.json");
	}

	public async init(): Promise<void> {
		if (this.initialized) return;

		await fs.mkdir(this.datadir, { recursive: true });

		this.db = await this.tryReadJsonFile<UploadDb>(this.uploadsPath, {});
		this.offerings = await this.tryReadJsonFile<CourseOfferingRow[]>(this.offeringsPath, []);
		this.courses = await this.tryReadJsonFile<StoredCourse[]>(this.coursesPath, []);
		this.sectionsByCourse = await this.tryReadJsonFile<StoredSectionsByCourse>(this.sectionsPath, {});

		this.initialized = true;
	}

	private ensureInitialized(): void {
		if (!this.initialized) {
			throw new Error("DiskStore not initialized. Call await store.init() before use.");
		}
	}

	private async tryReadJsonFile<T>(filePath: string, fallback: T): Promise<T> {
		try {
			const raw = await fs.readFile(filePath, "utf8");
			if (!raw.trim()) return fallback;
			return JSON.parse(raw) as T;
		} catch (err: unknown) {
			const e = err as { code?: string };
			if (e.code === "ENOENT") return fallback;
			throw err;
		}
	}

	public getUpload(id: string): UploadJob | undefined {
		this.ensureInitialized();
		return this.db[id];
	}

	public async putUpload(job: UploadJob): Promise<void> {
		this.ensureInitialized();
		const existing = this.db[job.id];
		if (existing && JSON.stringify(existing) === JSON.stringify(job)) return;
		this.db[job.id] = job;
		await fs.writeFile(this.uploadsPath, JSON.stringify(this.db, null, 2), "utf8");
	}

	public getAllOfferings(): CourseOfferingRow[] {
		this.ensureInitialized();
		return this.offerings.slice();
	}

	/**
	 * 推荐：用“覆盖”语义最简单最稳定（每次上传后用最新数据替换）。
	 * 如果你想要“追加合并”，我也能给你版本，但这会多一堆去重策略。
	 */
	public async replaceAllOfferings(rows: CourseOfferingRow[]): Promise<void> {
		this.ensureInitialized();
		if (JSON.stringify(this.offerings) === JSON.stringify(rows)) return;
		this.offerings = rows.slice();
		await fs.writeFile(this.offeringsPath, JSON.stringify(this.offerings, null, 2), "utf8");
	}

	public getAllCourses(): StoredCourse[] {
		this.ensureInitialized();
		return this.courses.map((c) => ({ ...c }));
	}

	public async replaceAllCourses(courses: StoredCourse[]): Promise<void> {
		this.ensureInitialized();
		const nextCourses = courses.map((c) => ({ ...c }));
		if (JSON.stringify(this.courses) === JSON.stringify(nextCourses)) return;
		this.courses = nextCourses;
		await fs.writeFile(this.coursesPath, JSON.stringify(this.courses, null, 2), "utf8");
	}

	public getAllSectionsByCourse(): StoredSectionsByCourse {
		this.ensureInitialized();
		return this.cloneSectionsByCourse(this.sectionsByCourse);
	}

	public async replaceAllSectionsByCourse(sectionsByCourse: StoredSectionsByCourse): Promise<void> {
		this.ensureInitialized();
		const nextSections = this.cloneSectionsByCourse(sectionsByCourse);
		if (JSON.stringify(this.sectionsByCourse) === JSON.stringify(nextSections)) return;
		this.sectionsByCourse = nextSections;
		await fs.writeFile(this.sectionsPath, JSON.stringify(this.sectionsByCourse, null, 2), "utf8");
	}

	private cloneSectionsByCourse(input: StoredSectionsByCourse): StoredSectionsByCourse {
		const out: StoredSectionsByCourse = {};
		for (const [courseId, sections] of Object.entries(input)) {
			out[courseId] = sections.map((s) => ({ ...s }));
		}
		return out;
	}
}
