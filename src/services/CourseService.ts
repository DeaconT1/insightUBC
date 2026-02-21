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

export interface CourseService {
	listCourses(limit: number, offset: number): Promise<{ items: Course[]; total: number }>;
	getCourse(id: string): Promise<Course | null>;
	upsertCourse(id: string, payload: CoursePayload): Promise<{ created: boolean; course: Course }>;

	/** 返回被删除的 course 完整信息 + deletedSections（与参考实现一致） */
	deleteCourse(
		id: string
	): Promise<{ id: string; title: string; dept: string; code: string; deletedSections: number } | null>;
}

export class EmptyCourseService implements CourseService {
	private readonly courses = new Map<string, Course>();

	public constructor(
		private readonly sectionService: SectionService,
		initialCourses: Course[] = []
	) {
		for (const c of initialCourses) {
			this.courses.set(c.id, { ...c });
		}
	}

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

	public async deleteCourse(
		id: string
	): Promise<{ id: string; title: string; dept: string; code: string; deletedSections: number } | null> {
		const course = this.courses.get(id);
		if (!course) return null;

		const deletedSections = await this.sectionService.deleteSectionsByCourse(id);
		this.courses.delete(id);

		return {
			id: course.id,
			title: course.title,
			dept: course.dept,
			code: course.code,
			deletedSections,
		};
	}
}
