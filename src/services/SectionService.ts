// src/services/SectionService.ts

export type Section = {
	id: string;
	instructor: string;
	year: number;
	avg: number;
	pass: number;
	fail: number;
	audit: number;
};

export type SectionPayload = Omit<Section, "id">;

export interface SectionService {
	listSections(courseId: string, limit: number, offset: number): Promise<{ items: Section[]; total: number }>;
	getSection(courseId: string, sectionId: string): Promise<Section | null>;
	upsertSection(
		courseId: string,
		sectionId: string,
		payload: SectionPayload
	): Promise<{ created: boolean; section: Section }>;
	deleteSection(courseId: string, sectionId: string): Promise<Section | null>;

	/** ✅ 新增：删除某 course 下全部 sections，返回删除数量 */
	deleteSectionsByCourse(courseId: string): Promise<number>;
}

type CourseSections = Map<string, Section>;

export class EmptySectionService implements SectionService {
	private readonly sectionsByCourse = new Map<string, CourseSections>();

	public constructor(initialSectionsByCourse: Record<string, Section[]> = {}) {
		for (const [courseId, sections] of Object.entries(initialSectionsByCourse)) {
			const perCourse = new Map<string, Section>();
			for (const section of sections) {
				perCourse.set(section.id, { ...section });
			}
			this.sectionsByCourse.set(courseId, perCourse);
		}
	}

	public async listSections(
		courseId: string,
		limit: number,
		offset: number
	): Promise<{ items: Section[]; total: number }> {
		const m = this.sectionsByCourse.get(courseId) ?? new Map<string, Section>();
		const sorted = [...m.values()].sort((a, b) => a.id.localeCompare(b.id));
		const total = sorted.length;
		const items = sorted.slice(offset, offset + limit);
		return { items, total };
	}

	public async getSection(courseId: string, sectionId: string): Promise<Section | null> {
		const m = this.sectionsByCourse.get(courseId);
		return m?.get(sectionId) ?? null;
	}

	public async upsertSection(
		courseId: string,
		sectionId: string,
		payload: SectionPayload
	): Promise<{ created: boolean; section: Section }> {
		const m = this.ensureCourseMap(courseId);
		const existed = m.has(sectionId);

		const section: Section = { id: sectionId, ...payload };
		m.set(sectionId, section);

		return { created: !existed, section };
	}

	public async deleteSection(courseId: string, sectionId: string): Promise<Section | null> {
		const m = this.sectionsByCourse.get(courseId);
		if (!m) return null;

		const existing = m.get(sectionId);
		if (!existing) return null;

		m.delete(sectionId);
		if (m.size === 0) this.sectionsByCourse.delete(courseId);

		return existing;
	}

	public async deleteSectionsByCourse(courseId: string): Promise<number> {
		const m = this.sectionsByCourse.get(courseId);
		if (!m) return 0;

		const count = m.size;
		this.sectionsByCourse.delete(courseId);
		return count;
	}

	private ensureCourseMap(courseId: string): CourseSections {
		const existing = this.sectionsByCourse.get(courseId);
		if (existing) return existing;

		const created: CourseSections = new Map<string, Section>();
		this.sectionsByCourse.set(courseId, created);
		return created;
	}
}
