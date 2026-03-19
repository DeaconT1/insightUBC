// src/storage/schema.ts
export type DatasetKind = "course_offerings" | "facilities";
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

export interface FacilitiesWorkStats {
	buildings_seen: number;
	buildings_added: number;
	buildings_modified: number;
	rooms_seen: number;
	rooms_added: number;
	rooms_modified: number;
}

export interface FacilitiesUploadStats {
	buildings_added: number;
	buildings_modified: number;
	rooms_added: number;
	rooms_modified: number;
}

export function emptyFacilitiesWorkStats(): FacilitiesWorkStats {
	return {
		buildings_seen: 0,
		buildings_added: 0,
		buildings_modified: 0,
		rooms_seen: 0,
		rooms_added: 0,
		rooms_modified: 0,
	};
}

export function toFacilitiesUploadStats(stats: FacilitiesWorkStats): FacilitiesUploadStats {
	return {
		buildings_added: stats.buildings_added,
		buildings_modified: stats.buildings_modified,
		rooms_added: stats.rooms_added,
		rooms_modified: stats.rooms_modified,
	};
}

export type UploadStats = CourseOfferingsUploadStats | FacilitiesUploadStats;

export interface UploadJob {
	id: string;
	status: UploadStatus;
	kind: DatasetKind;
	stats: UploadStats;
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

export type StoredBuilding = {
	id: string;
	name: string;
	address: string;
	lat: number;
	lon: number;
};

export type StoredRoom = {
	id: string;
	building: string;
	number: string;
	seats: number;
	type: string;
	furniture: string;
	href: string;
};

export type StoredRoomsByBuilding = Record<string, StoredRoom[]>;
