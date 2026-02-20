// src/services/CourseService.ts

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
	deleteCourse(id: string): Promise<{ id: string; deletedSections: number } | null>;
}

export class EmptyCourseService implements CourseService {
	private readonly courses = new Map<string, Course>();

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

	public async deleteCourse(id: string): Promise<{ id: string; deletedSections: number } | null> {
		const existed = this.courses.has(id);
		if (!existed) return null;

		// 目前没有 sections 数据源，所以先返回 0；后续接入 sections 存储时改这里
		this.courses.delete(id);
		return { id, deletedSections: 0 };
	}
}
