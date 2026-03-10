import JSZip from "jszip";

import { courseIdOf, listCourseFiles, parseCourseFile, type Offering } from "../domain/datasets/courseUpload";
import type { SectionService } from "./SectionService";
import type { CourseService } from "./CourseService";
import type { DiskStore } from "../storage/DiskStore";
import {
	emptyCourseOfferingsStats,
	type CourseOfferingsUploadStats,
	type CourseOfferingRow,
	type StoredCourse,
	type StoredSectionsByCourse,
} from "../storage/schema";

export class CourseUploadProcessor {
	public constructor(
		private readonly store: DiskStore,
		private readonly courseService: CourseService,
		private readonly sectionService: SectionService
	) {}

	public async processCourseZipAndLoadResources(zip: JSZip): Promise<CourseOfferingsUploadStats> {
		const files = listCourseFiles(zip);
		const stats = emptyCourseOfferingsStats();
		stats.files_total = files.length;

		const allOfferings = await this.collectOfferingsFromFiles(zip, files, stats);
		if (allOfferings.length === 0) return stats;

		const courseIdToTitle = this.computeMostRecentTitlePerCourse(allOfferings);
		await this.upsertCourses(allOfferings, courseIdToTitle, stats);
		await this.upsertSections(allOfferings, stats);
		await this.persistResourcesAndOfferings();
		return stats;
	}

	private async collectOfferingsFromFiles(
		zip: JSZip,
		files: string[],
		stats: CourseOfferingsUploadStats
	): Promise<Offering[]> {
		const allOfferings: Offering[] = [];
		const parsedFiles = await Promise.all(files.map(async (entryName) => parseCourseFile(zip, entryName)));
		for (const parsed of parsedFiles) {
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
		for (const offering of offerings) {
			const courseId = courseIdOf(offering);
			const current = courseToLatest.get(courseId);
			if (!current || offering.sourceYear >= current.year) {
				courseToLatest.set(courseId, { title: offering.title, year: offering.sourceYear });
			}
		}

		return new Map([...courseToLatest.entries()].map(([courseId, latest]) => [courseId, latest.title]));
	}

	private async upsertCourses(
		offerings: Offering[],
		courseIdToTitle: Map<string, string>,
		stats: CourseOfferingsUploadStats
	): Promise<void> {
		const seen = new Set<string>();
		const tasks: Array<Promise<void>> = [];

		for (const offering of offerings) {
			const courseId = courseIdOf(offering);
			if (seen.has(courseId)) continue;
			seen.add(courseId);

			const payload = {
				code: offering.course,
				title: courseIdToTitle.get(courseId) ?? offering.title,
				dept: offering.subject,
			};

			tasks.push(this.upsertSingleCourse(courseId, payload, stats));
		}

		await Promise.all(tasks);
	}

	private async upsertSingleCourse(
		courseId: string,
		payload: { code: string; title: string; dept: string },
		stats: CourseOfferingsUploadStats
	): Promise<void> {
		stats.courses_seen += 1;
		const existing = await this.courseService.getCourse(courseId);
		const { created } = await this.courseService.upsertCourse(courseId, payload);
		if (created) {
			stats.courses_added += 1;
			return;
		}
		if (existing?.code !== payload.code || existing.title !== payload.title || existing.dept !== payload.dept) {
			stats.courses_modified += 1;
		}
	}

	private async upsertSections(offerings: Offering[], stats: CourseOfferingsUploadStats): Promise<void> {
		const seen = new Set<string>();
		const tasks = offerings
			.filter((offering) => {
				const key = `${courseIdOf(offering)}:${offering.offeringId}`;
				if (seen.has(key)) return false;
				seen.add(key);
				return true;
			})
			.map(async (offering) => this.upsertOneSection(offering, stats));
		await Promise.all(tasks);
	}

	private async upsertOneSection(offering: Offering, stats: CourseOfferingsUploadStats): Promise<void> {
		const courseId = courseIdOf(offering);
		const payload = {
			instructor: offering.professor,
			year: offering.sectionYear,
			avg: offering.avg,
			pass: offering.pass,
			fail: offering.fail,
			audit: offering.audit,
		};

		stats.sections_seen += 1;
		const existing = await this.sectionService.getSection(courseId, offering.offeringId);
		const { created } = await this.sectionService.upsertSection(courseId, offering.offeringId, payload);
		if (created) {
			stats.sections_added += 1;
			return;
		}

		if (
			existing?.instructor !== payload.instructor ||
			existing.year !== payload.year ||
			existing.avg !== payload.avg ||
			existing.pass !== payload.pass ||
			existing.fail !== payload.fail ||
			existing.audit !== payload.audit
		) {
			stats.sections_modified += 1;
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
			sectionsByCourse[course.id] = sections.map((section) => ({ ...section }));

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

		return { courses: courses.map((course) => ({ ...course })), sectionsByCourse, offerings };
	}
}
