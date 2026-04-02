import crypto from "crypto";

import { CourseUploadProcessor } from "./CourseUploadProcessor";
import type { BuildingService } from "./BuildingService";
import type { CourseService } from "./CourseService";
import type { SectionService } from "./SectionService";
import { FacilitiesIngestService } from "./datasets/FacilitiesIngestService";
import { UploadJobRepository, type UploadJobRepositoryLike } from "../repositories/UploadJobRepository";
import { hasRootCoursesDirectory, tryLoadZip, type DatasetFatalMessage } from "../domain/datasets/validate";
import type { DiskStore } from "../storage/DiskStore";
import {
	emptyCourseOfferingsStats,
	emptyFacilitiesWorkStats,
	type CourseOfferingsUploadStats,
	type DatasetKind,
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

function emptyStatsForKind(kind: DatasetKind): UploadStats {
	return kind === "course_offerings"
		? emptyCourseOfferingsStats()
		: toFacilitiesUploadStats(emptyFacilitiesWorkStats());
}

export class DatasetService {
	private readonly courseUploadProcessor: CourseUploadProcessor;
	private readonly facilitiesIngestService: FacilitiesIngestService;
	private readonly uploadJobRepository: UploadJobRepositoryLike;

	public constructor(
		private readonly store: DiskStore,
		private readonly courseService: CourseService,
		private readonly sectionService: SectionService,
		private readonly buildingService?: BuildingService,
		uploadJobRepository?: UploadJobRepositoryLike
	) {
		this.courseUploadProcessor = new CourseUploadProcessor(store, courseService, sectionService);
		this.facilitiesIngestService = new FacilitiesIngestService(store, buildingService);
		this.uploadJobRepository = uploadJobRepository ?? new UploadJobRepository(store);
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

		await this.uploadJobRepository.save(job);
		setImmediate(() => {
			void this.processUpload(job, archive);
		});

		return { id, status: "processing", kind, message: MESSAGE_ACCEPTED };
	}

	public async getUpload(id: string): Promise<UploadJob | undefined> {
		return this.uploadJobRepository.getById(id);
	}

	private async processUpload(job: UploadJob, archive: Buffer): Promise<void> {
		try {
			const result =
				job.kind === "course_offerings"
					? await this.processCourseOfferingsUpload(archive)
					: await this.facilitiesIngestService.processUpload(archive);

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

	private async markFailed(job: UploadJob, message: UploadJob["message"]): Promise<void> {
		await this.uploadJobRepository.save({
			...job,
			status: "failed",
			message,
			updatedAt: Date.now(),
		});
	}

	private async markCompleted(job: UploadJob, stats: UploadStats): Promise<void> {
		await this.uploadJobRepository.save({
			...job,
			status: "completed",
			stats,
			message: MESSAGE_COMPLETE,
			updatedAt: Date.now(),
		});
	}
}
