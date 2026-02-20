// src/services/DatasetService.ts
import crypto from "crypto";
import { DiskStore } from "../storage/DiskStore";
import { DatasetKind, UploadJob, emptyCourseOfferingsStats } from "../storage/schema";

export interface CreateUploadResponse {
	id: string;
	status: "processing";
	kind: DatasetKind;
	message: "Processing in progress";
}

const ID_RANDOM_BYTES = 6;

export class DatasetService {
	private readonly uploads = new Map<string, UploadJob>();

	public constructor(private readonly store: DiskStore) {}

	public async createUpload(kind: DatasetKind): Promise<CreateUploadResponse> {
		const id = `upload_${crypto.randomBytes(ID_RANDOM_BYTES).toString("hex")}`;
		const now = Date.now();

		const job: UploadJob = {
			id,
			status: "processing",
			kind,
			stats: emptyCourseOfferingsStats(),
			message: "Processing in progress",
			createdAt: now,
			updatedAt: now,
		};

		this.uploads.set(id, job);

		// ✅ 必须 await
		await this.store.putUpload(job);

		return { id, status: "processing", kind, message: "Processing in progress" };
	}

	public getUpload(id: string): UploadJob | undefined {
		return this.uploads.get(id) ?? this.store.getUpload(id);
	}
}
