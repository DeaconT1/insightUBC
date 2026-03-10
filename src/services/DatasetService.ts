import crypto from "crypto";

import JSZip from "jszip";

import { CourseUploadProcessor } from "./CourseUploadProcessor";
import type { CourseService } from "./CourseService";
import type { SectionService } from "./SectionService";
import {
	type BuildingSeed,
	type ProcessedBuilding,
	extractBuildingsFromTable,
	findViewsTable,
	parseHtmlDocument,
	processBuildingSeeds,
	sameBuilding,
	sameRoom,
	toBuildingRecord,
	toRoomRecord,
} from "../domain/datasets/facilitiesUpload";
import { hasRootCoursesDirectory, tryLoadZip, type DatasetFatalMessage } from "../domain/datasets/validate";
import type { DiskStore } from "../storage/DiskStore";
import {
	emptyCourseOfferingsStats,
	emptyFacilitiesStats,
	type CourseOfferingsUploadStats,
	type DatasetKind,
	type FacilitiesUploadStats,
	type StoredRoom,
	type StoredRoomsByBuilding,
	type UploadJob,
	type UploadStats,
} from "../storage/schema";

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
const MESSAGE_FAILED_COURSES_ROOT = "Missing root courses directory" as const;
const MESSAGE_FAILED_INDEX = "Missing index.htm file" as const;
const MESSAGE_FAILED_INDEX_PARSE = "index.htm could not be parsed" as const;
const MESSAGE_FAILED_BUILDING_TABLE = "No building table found in index.htm" as const;

type RoomsMapByBuilding = Map<string, Map<string, StoredRoom>>;

function emptyStatsForKind(kind: DatasetKind): UploadStats {
	return kind === "course_offerings" ? emptyCourseOfferingsStats() : emptyFacilitiesStats();
}

export class DatasetService {
	private readonly courseUploadProcessor: CourseUploadProcessor;

	public constructor(
		private readonly store: DiskStore,
		private readonly courseService: CourseService,
		private readonly sectionService: SectionService
	) {
		this.courseUploadProcessor = new CourseUploadProcessor(store, courseService, sectionService);
	}

	public async createUpload(kind: DatasetKind, archive: Buffer): Promise<CreateUploadResponse> {
		const id = `upload_${crypto.randomBytes(ID_RANDOM_BYTES).toString("hex")}`;
		const now = Date.now();

		const job: UploadJob = {
			id,
			status: "processing",
			kind,
			stats: emptyStatsForKind(kind),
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
			const result =
				job.kind === "course_offerings"
					? await this.processCourseOfferingsUpload(archive)
					: await this.processFacilitiesUpload(archive);

			if ("message" in result) {
				await this.markFailed(job, result.message);
				return;
			}

			await this.markCompleted(job, result.stats);
		} catch {
			await this.markFailed(job, MESSAGE_FAILED_ZIP);
		}
	}

	private async processCourseOfferingsUpload(
		archive: Buffer
	): Promise<{ stats: CourseOfferingsUploadStats } | { message: DatasetFatalMessage }> {
		const zipResult = await tryLoadZip(archive);
		if (!zipResult.ok) return { message: zipResult.message };
		if (!hasRootCoursesDirectory(zipResult.zip)) return { message: MESSAGE_FAILED_COURSES_ROOT };

		const stats = await this.courseUploadProcessor.processCourseZipAndLoadResources(zipResult.zip);
		return { stats };
	}

	private async processFacilitiesUpload(
		archive: Buffer
	): Promise<{ stats: FacilitiesUploadStats } | { message: DatasetFatalMessage }> {
		const zipResult = await tryLoadZip(archive);
		if (!zipResult.ok) return { message: zipResult.message };

		const indexFile = zipResult.zip.file("index.htm");
		if (!indexFile) return { message: MESSAGE_FAILED_INDEX };

		const indexHtml = await indexFile.async("string").catch(() => null);
		if (indexHtml === null) return { message: MESSAGE_FAILED_INDEX_PARSE };

		const document = parseHtmlDocument(indexHtml);
		if (!document) return { message: MESSAGE_FAILED_INDEX_PARSE };

		const buildingTable = findViewsTable(document);
		if (!buildingTable) return { message: MESSAGE_FAILED_BUILDING_TABLE };

		const stats = await this.upsertFacilities(zipResult.zip, extractBuildingsFromTable(buildingTable));
		return { stats };
	}

	private makeRoomsMapByBuilding(existingRoomsByBuilding: StoredRoomsByBuilding): RoomsMapByBuilding {
		const nextRoomsByBuilding = new Map<string, Map<string, StoredRoom>>();
		for (const [buildingId, rooms] of Object.entries(existingRoomsByBuilding)) {
			nextRoomsByBuilding.set(buildingId, new Map(rooms.map((room) => [room.id, room])));
		}
		return nextRoomsByBuilding;
	}

	private processBuildingRooms(
		processed: ProcessedBuilding,
		buildingId: string,
		roomMap: Map<string, StoredRoom>,
		stats: FacilitiesUploadStats
	): number {
		let validCount = 0;
		for (const roomSeed of processed.rooms) {
			const roomRecord = toRoomRecord(buildingId, roomSeed);
			if (roomRecord) {
				validCount++;
				stats.rooms_seen++;
				const existingRoom = roomMap.get(roomRecord.id);
				if (!existingRoom) stats.rooms_added++;
				else if (!sameRoom(existingRoom, roomRecord)) stats.rooms_modified++;
				roomMap.set(roomRecord.id, roomRecord);
			}
		}
		return validCount;
	}

	private async upsertFacilities(zip: JSZip, buildings: BuildingSeed[]): Promise<FacilitiesUploadStats> {
		const stats = emptyFacilitiesStats();
		const existingBuildings = new Map(this.store.getAllBuildings().map((b) => [b.id, b]));
		const nextRoomsByBuilding = this.makeRoomsMapByBuilding(this.store.getAllRoomsByBuilding());
		const processedBuildings = await processBuildingSeeds(zip, buildings);

		for (const processed of processedBuildings) {
			if (!processed.geolocation) continue;

			const { lat, lon } = processed.geolocation;
			const buildingRecord = toBuildingRecord(processed.building, lat, lon);
			if (!buildingRecord) continue;

			const roomMap = nextRoomsByBuilding.get(buildingRecord.id) ?? new Map<string, StoredRoom>();

			let validCount = 0;
			for (const roomSeed of processed.rooms) {
				const roomRecord = toRoomRecord(buildingRecord.id, roomSeed);
				if (roomRecord) {
					validCount++;
					stats.rooms_seen++;
					const existingRoom = roomMap.get(roomRecord.id);
					if (!existingRoom) stats.rooms_added++;
					else if (!sameRoom(existingRoom, roomRecord)) stats.rooms_modified++;
					roomMap.set(roomRecord.id, roomRecord);
				}
			}

			if (validCount === 0) continue;

			stats.buildings_seen++;
			const existingBuilding = existingBuildings.get(buildingRecord.id);
			if (!existingBuilding) stats.buildings_added++;
			else if (!sameBuilding(existingBuilding, buildingRecord)) stats.buildings_modified++;

			existingBuildings.set(buildingRecord.id, buildingRecord);
			nextRoomsByBuilding.set(buildingRecord.id, roomMap);
		}

		await this.store.replaceAllBuildings([...existingBuildings.values()]);
		await this.store.replaceAllRoomsByBuilding(this.toStoredRoomsByBuilding(nextRoomsByBuilding));
		return stats;
	}

	private toStoredRoomsByBuilding(roomsByBuilding: Map<string, Map<string, StoredRoom>>): StoredRoomsByBuilding {
		const out: StoredRoomsByBuilding = {};
		for (const [buildingId, rooms] of roomsByBuilding) {
			out[buildingId] = [...rooms.values()];
		}
		return out;
	}

	private async markFailed(job: UploadJob, message: UploadJob["message"]): Promise<void> {
		await this.store.putUpload({
			...job,
			status: "failed",
			message,
			updatedAt: Date.now(),
		});
	}

	private async markCompleted(job: UploadJob, stats: UploadStats): Promise<void> {
		await this.store.putUpload({
			...job,
			status: "completed",
			stats,
			message: MESSAGE_COMPLETE,
			updatedAt: Date.now(),
		});
	}
}
