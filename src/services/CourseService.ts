// src/services/CourseService.ts
import type { SectionService } from "./SectionService";

export type Course = {
	id: string;
	title: string;
	dept: string;
	code: string;
};

export type CoursePayload = {
	title: string;
	dept: string;
	code: string;
};

export type DeleteCourseResult = {
	id: string;
	deletedSections: number;
};

export interface CourseService {
	listCourses(limit: number, offset: number): Promise<{ items: Course[]; total: number }>;
	getCourse(id: string): Promise<Course | null>;
	upsertCourse(id: string, payload: CoursePayload): Promise<{ created: boolean; course: Course }>;
	deleteCourse(id: string): Promise<DeleteCourseResult | undefined>;
}

export class EmptyCourseService implements CourseService {
	private readonly courses = new Map<string, Course>();

	public constructor(private readonly sections?: SectionService) {}

	public async listCourses(limit: number, offset: number): Promise<{ items: Course[]; total: number }> {
		const sorted = [...this.courses.values()].sort((a, b) => a.id.localeCompare(b.id));
		const total = sorted.length;
		const items = sorted.slice(offset, offset + limit);
		return { items, total };
	}

	public async getCourse(id: string): Promise<Course | null> {
		return this.courses.get(id) ?? null;
	}

	public async upsertCourse(id: string, payload: CoursePayload): Promise<{ created: boolean; course: Course }> {
		const existed = this.courses.has(id);
		const course: Course = { id, ...payload };
		this.courses.set(id, course);
		return { created: !existed, course };
	}

	public async deleteCourse(id: string): Promise<DeleteCourseResult | undefined> {
		if (!this.courses.has(id)) return undefined;

		const deletedSections = this.sections ? await this.sections.deleteSectionsByCourse(id) : 0;

		this.courses.delete(id);
		return { id, deletedSections };
	}
}
