// src/services/DatasetService.ts
import crypto from "crypto";
import type { DiskStore } from "../storage/DiskStore";
import { emptyCourseOfferingsStats, type DatasetKind, type UploadJob } from "../storage/schema";

export interface CreateUploadResponse {
	id: string;
	status: "processing";
	kind: DatasetKind;
	message: "Processing in progress";
}

const ID_RANDOM_BYTES = 6;
const MESSAGE_PROCESSING = "Processing in progress" as const;

export class DatasetService {
	public constructor(private readonly store: DiskStore) {}

	public async createUpload(kind: DatasetKind, _archive: Buffer): Promise<CreateUploadResponse> {
		const id = `upload_${crypto.randomBytes(ID_RANDOM_BYTES).toString("hex")}`;
		const now = Date.now();

		const job: UploadJob = {
			id,
			status: "processing",
			kind,
			stats: emptyCourseOfferingsStats(),
			message: MESSAGE_PROCESSING,
			createdAt: now,
			updatedAt: now,
		};

		await this.store.putUpload(job);
		return { id, status: "processing", kind, message: MESSAGE_PROCESSING };
	}

	public async getUpload(id: string): Promise<UploadJob | undefined> {
		return this.store.getUpload(id);
	}
}
