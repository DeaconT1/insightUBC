import crypto from "crypto";

import JSZip from "jszip";

import { CourseUploadProcessor } from "./CourseUploadProcessor";
import type { CourseService } from "./CourseService";
import type { SectionService } from "./SectionService";
import {
	type BuildingSeed,
	type ProcessedBuilding,
	type RoomSeed,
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
import type { BuildingService } from "./BuildingService";
import {
	emptyCourseOfferingsStats,
	emptyFacilitiesStats,
	type CourseOfferingsUploadStats,
	type DatasetKind,
	type FacilitiesUploadStats,
	type StoredBuilding,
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

	private async loadFacilitiesState(): Promise<{
		existingBuildings: Map<string, StoredBuilding>;
		nextRoomsByBuilding: RoomsMapByBuilding;
	}> {
		const [buildings, roomsByBuilding] = this.buildingService
			? await Promise.all([this.buildingService.getAllBuildings(), this.buildingService.getAllRoomsByBuilding()])
			: [this.store.getAllBuildings(), this.store.getAllRoomsByBuilding()];
		return {
			existingBuildings: new Map(buildings.map((building) => [building.id, building])),
			nextRoomsByBuilding: this.makeRoomsMapByBuilding(roomsByBuilding),
		};
	}

	private collectRoomUpserts(
		buildingId: string,
		roomSeeds: RoomSeed[],
		roomMap: Map<string, StoredRoom>,
		stats: FacilitiesUploadStats
	): StoredRoom[] {
		const roomRecords: StoredRoom[] = [];
		for (const roomSeed of roomSeeds) {
			const roomRecord = toRoomRecord(buildingId, roomSeed);
			if (!roomRecord) continue;

			stats.rooms_seen++;
			const existingRoom = roomMap.get(roomRecord.id);
			if (!existingRoom) stats.rooms_added++;
			else if (!sameRoom(existingRoom, roomRecord)) stats.rooms_modified++;

			roomMap.set(roomRecord.id, roomRecord);
			roomRecords.push(roomRecord);
		}
		return roomRecords;
	}

	private collectFacilitiesUpserts(
		processedBuildings: ProcessedBuilding[],
		existingBuildings: Map<string, StoredBuilding>,
		nextRoomsByBuilding: RoomsMapByBuilding,
		stats: FacilitiesUploadStats
	): { buildingRecords: StoredBuilding[]; roomRecords: StoredRoom[] } {
		const buildingRecords: StoredBuilding[] = [];
		const roomRecords: StoredRoom[] = [];

		for (const processed of processedBuildings) {
			if (!processed.geolocation) continue;
			const geolocation = processed.geolocation;
			const buildingRecord = toBuildingRecord(processed.building, geolocation.lat, geolocation.lon);
			if (!buildingRecord) continue;

			const roomMap = nextRoomsByBuilding.get(buildingRecord.id) ?? new Map<string, StoredRoom>();
			roomRecords.push(...this.collectRoomUpserts(buildingRecord.id, processed.rooms, roomMap, stats));
			nextRoomsByBuilding.set(buildingRecord.id, roomMap);

			stats.buildings_seen++;
			const existing = existingBuildings.get(buildingRecord.id);
			if (!existing) stats.buildings_added++;
			else if (!sameBuilding(existing, buildingRecord)) stats.buildings_modified++;
			existingBuildings.set(buildingRecord.id, buildingRecord);
			buildingRecords.push(buildingRecord);
		}
		return { buildingRecords, roomRecords };
	}

	private async applyFacilitiesToBuildingService(
		buildingRecords: StoredBuilding[],
		roomRecords: StoredRoom[]
	): Promise<void> {
		const buildingService = this.buildingService;
		if (!buildingService) return;

		await Promise.all(
			buildingRecords.map(async (building) =>
				buildingService.upsertBuilding(building.id, {
					name: building.name,
					address: building.address,
					lat: building.lat,
					lon: building.lon,
				})
			)
		);
		await Promise.all(
			roomRecords.map(async (room) =>
				buildingService.upsertRoom(room.building, room.id, {
					building: room.building,
					number: room.number,
					seats: room.seats,
					type: room.type,
					furniture: room.furniture,
					href: room.href,
				})
			)
		);
	}

	private async persistFacilitiesState(
		existingBuildings: Map<string, StoredBuilding>,
		nextRoomsByBuilding: RoomsMapByBuilding
	): Promise<void> {
		if (this.buildingService) {
			const [buildings, roomsByBuilding] = await Promise.all([
				this.buildingService.getAllBuildings(),
				this.buildingService.getAllRoomsByBuilding(),
			]);
			await Promise.all([
				this.store.replaceAllBuildings(buildings),
				this.store.replaceAllRoomsByBuilding(roomsByBuilding),
			]);
			return;
		}

		await Promise.all([
			this.store.replaceAllBuildings([...existingBuildings.values()]),
			this.store.replaceAllRoomsByBuilding(this.toStoredRoomsByBuilding(nextRoomsByBuilding)),
		]);
	}

	private async upsertFacilities(zip: JSZip, buildings: BuildingSeed[]): Promise<FacilitiesUploadStats> {
		const stats = emptyFacilitiesStats();
		const { existingBuildings, nextRoomsByBuilding } = await this.loadFacilitiesState();
		const processedBuildings = await processBuildingSeeds(zip, buildings);
		const { buildingRecords, roomRecords } = this.collectFacilitiesUpserts(
			processedBuildings,
			existingBuildings,
			nextRoomsByBuilding,
			stats
		);
		await this.applyFacilitiesToBuildingService(buildingRecords, roomRecords);
		await this.persistFacilitiesState(existingBuildings, nextRoomsByBuilding);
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
