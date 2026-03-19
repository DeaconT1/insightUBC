import crypto from "crypto";

import JSZip from "jszip";

import { CourseUploadProcessor } from "./CourseUploadProcessor";
import type { BuildingService } from "./BuildingService";
import type { CourseService } from "./CourseService";
import type { SectionService } from "./SectionService";
import {
	type BuildingSeed,
	type ProcessedBuilding,
	extractBuildingsFromTable,
	findBuildingTable,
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
	emptyFacilitiesWorkStats,
	type CourseOfferingsUploadStats,
	type DatasetKind,
	type FacilitiesUploadStats,
	type FacilitiesWorkStats,
	type StoredBuilding,
	type StoredRoom,
	type StoredRoomsByBuilding,
	type UploadJob,
	type UploadStats,
	toFacilitiesUploadStats,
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
type FacilitiesState = {
	existingBuildings: Map<string, StoredBuilding>;
	nextRoomsByBuilding: RoomsMapByBuilding;
};

function emptyStatsForKind(kind: DatasetKind): UploadStats {
	return kind === "course_offerings"
		? emptyCourseOfferingsStats()
		: toFacilitiesUploadStats(emptyFacilitiesWorkStats());
}

export class DatasetService {
	private readonly courseUploadProcessor: CourseUploadProcessor;

	public constructor(
		private readonly store: DiskStore,
		private readonly courseService: CourseService,
		private readonly sectionService: SectionService,
		private readonly buildingService?: BuildingService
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
		setImmediate(() => {
			void this.processUpload(job, archive);
		});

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

		const buildingTable = findBuildingTable(document);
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

	private async upsertFacilities(zip: JSZip, buildings: BuildingSeed[]): Promise<FacilitiesUploadStats> {
		const stats = emptyFacilitiesWorkStats();
		const { existingBuildings, nextRoomsByBuilding } = await this.loadFacilitiesState();
		const processedBuildings = await processBuildingSeeds(zip, buildings);

		for (const processed of processedBuildings) {
			this.mergeProcessedFacility(stats, existingBuildings, nextRoomsByBuilding, processed);
		}

		await this.persistFacilitiesState(existingBuildings, nextRoomsByBuilding);
		return toFacilitiesUploadStats(stats);
	}

	private async loadFacilitiesState(): Promise<FacilitiesState> {
		const currentBuildings = this.buildingService
			? await this.buildingService.getAllBuildings()
			: this.store.getAllBuildings();
		const currentRoomsByBuilding = this.buildingService
			? await this.buildingService.getAllRoomsByBuilding()
			: this.store.getAllRoomsByBuilding();

		return {
			existingBuildings: new Map(currentBuildings.map((building) => [building.id, building])),
			nextRoomsByBuilding: this.makeRoomsMapByBuilding(currentRoomsByBuilding),
		};
	}

	private mergeProcessedFacility(
		stats: FacilitiesWorkStats,
		existingBuildings: Map<string, StoredBuilding>,
		nextRoomsByBuilding: RoomsMapByBuilding,
		processed: ProcessedBuilding
	): void {
		if (!processed.geolocation) return;

		const { lat, lon } = processed.geolocation;
		const buildingRecord = toBuildingRecord(processed.building, lat, lon);
		if (!buildingRecord) return;

		const roomMap = nextRoomsByBuilding.get(buildingRecord.id) ?? new Map<string, StoredRoom>();
		this.mergeFacilityRooms(stats, roomMap, buildingRecord.id, processed.rooms);
		this.mergeFacilityBuilding(stats, existingBuildings, buildingRecord);
		nextRoomsByBuilding.set(buildingRecord.id, roomMap);
	}

	private mergeFacilityRooms(
		stats: FacilitiesWorkStats,
		roomMap: Map<string, StoredRoom>,
		buildingId: string,
		roomSeeds: ProcessedBuilding["rooms"]
	): void {
		for (const roomSeed of roomSeeds) {
			const roomRecord = toRoomRecord(buildingId, roomSeed);
			if (!roomRecord) continue;

			stats.rooms_seen++;
			const existingRoom = roomMap.get(roomRecord.id);
			if (!existingRoom) stats.rooms_added++;
			else if (!sameRoom(existingRoom, roomRecord)) stats.rooms_modified++;
			roomMap.set(roomRecord.id, roomRecord);
		}
	}

	private mergeFacilityBuilding(
		stats: FacilitiesWorkStats,
		existingBuildings: Map<string, StoredBuilding>,
		buildingRecord: StoredBuilding
	): void {
		stats.buildings_seen++;
		const existingBuilding = existingBuildings.get(buildingRecord.id);
		if (!existingBuilding) stats.buildings_added++;
		else if (!sameBuilding(existingBuilding, buildingRecord)) stats.buildings_modified++;

		existingBuildings.set(buildingRecord.id, buildingRecord);
	}

	private async persistFacilitiesState(
		existingBuildings: Map<string, StoredBuilding>,
		nextRoomsByBuilding: RoomsMapByBuilding
	): Promise<void> {
		const nextBuildings = [...existingBuildings.values()];
		const nextRooms = this.toStoredRoomsByBuilding(nextRoomsByBuilding);

		if (this.buildingService) {
			await this.buildingService.replaceAllBuildingsAndRooms(nextBuildings, nextRooms);
		}

		await this.store.replaceAllBuildings(nextBuildings);
		await this.store.replaceAllRoomsByBuilding(nextRooms);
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
