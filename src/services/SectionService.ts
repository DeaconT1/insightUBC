// src/services/SectionService.ts
import type { SectionPayload } from "../domain/sections/validate";

export type Section = {
	id: string;
	courseId: string;
	instructor: string;
	year: number;
	avg: number;
	pass: number;
	fail: number;
	audit: number;
};

export interface SectionService {
	listSections(courseId: string, limit: number, offset: number): Promise<{ items: Section[]; total: number }>;
	getSection(courseId: string, sectionId: string): Promise<Section | null>;
	upsertSection(
		courseId: string,
		sectionId: string,
		payload: SectionPayload
	): Promise<{ created: boolean; section: Section }>;
	deleteSection(courseId: string, sectionId: string): Promise<{ id: string } | undefined>;

	// 给 Course delete 用：删光某门课的 sections，并返回删掉数量
	deleteSectionsByCourse(courseId: string): Promise<number>;
}

export class EmptySectionService implements SectionService {
	// courseId -> (sectionId -> Section)
	private readonly byCourse = new Map<string, Map<string, Section>>();

	public async listSections(
		courseId: string,
		limit: number,
		offset: number
	): Promise<{ items: Section[]; total: number }> {
		const m = this.byCourse.get(courseId);
		const all = m ? [...m.values()] : [];
		all.sort((a, b) => a.id.localeCompare(b.id));

		const total = all.length;
		const items = all.slice(offset, offset + limit);
		return { items, total };
	}

	public async getSection(courseId: string, sectionId: string): Promise<Section | null> {
		return this.byCourse.get(courseId)?.get(sectionId) ?? null;
	}

	public async upsertSection(
		courseId: string,
		sectionId: string,
		payload: SectionPayload
	): Promise<{ created: boolean; section: Section }> {
		let m = this.byCourse.get(courseId);
		if (!m) {
			m = new Map<string, Section>();
			this.byCourse.set(courseId, m);
		}

		const existed = m.has(sectionId);
		const section: Section = {
			id: sectionId,
			courseId,
			...payload,
		};
		m.set(sectionId, section);
		return { created: !existed, section };
	}

	public async deleteSection(courseId: string, sectionId: string): Promise<{ id: string } | undefined> {
		const m = this.byCourse.get(courseId);
		if (!m?.has(sectionId)) return undefined;

		m.delete(sectionId);
		if (m.size === 0) this.byCourse.delete(courseId);

		return { id: sectionId };
	}

	public async deleteSectionsByCourse(courseId: string): Promise<number> {
		const m = this.byCourse.get(courseId);
		if (!m) return 0;
		const n = m.size;
		this.byCourse.delete(courseId);
		return n;
	}
}
