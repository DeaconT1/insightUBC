// src/storage/schema.ts
export type DatasetKind = "course_offerings";
export type UploadStatus = "processing" | "completed" | "failed";

export interface CourseOfferingsUploadStats {
	files_total: number;
	files_processed: number;
	files_skipped: number;
	courses_seen: number;
	courses_added: number;
	courses_modified: number;
	sections_seen: number;
	sections_added: number;
	sections_modified: number;
}

export function emptyCourseOfferingsStats(): CourseOfferingsUploadStats {
	return {
		files_total: 0,
		files_processed: 0,
		files_skipped: 0,
		courses_seen: 0,
		courses_added: 0,
		courses_modified: 0,
		sections_seen: 0,
		sections_added: 0,
		sections_modified: 0,
	};
}

export interface UploadJob {
	id: string;
	status: UploadStatus;
	kind: DatasetKind;
	stats: CourseOfferingsUploadStats;
	message: string;
	createdAt: number;
	updatedAt: number;
}

/**
 * Flattened course_offerings row used by Search.
 * Keys MUST match domain/query/types.ts fields.
 */
export type CourseOfferingRow = {
	dept: string;
	code: string;
	title: string;
	instructor: string;
	year: number;
	avg: number;
	pass: number;
	fail: number;
	audit: number;
};

export type StoredCourse = {
	id: string;
	title: string;
	dept: string;
	code: string;
};

export type StoredSection = {
	id: string;
	instructor: string;
	year: number;
	avg: number;
	pass: number;
	fail: number;
	audit: number;
};

export type StoredSectionsByCourse = Record<string, StoredSection[]>;
