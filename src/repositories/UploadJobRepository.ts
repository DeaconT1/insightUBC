import type { DiskStore } from "../storage/DiskStore";
import type { UploadJob } from "../storage/schema";

export interface UploadJobRepositoryLike {
	getById(id: string): Promise<UploadJob | undefined>;
	save(job: UploadJob): Promise<void>;
}

export class UploadJobRepository implements UploadJobRepositoryLike {
	public constructor(private readonly store: Pick<DiskStore, "getUpload" | "putUpload">) {}

	public async getById(id: string): Promise<UploadJob | undefined> {
		return this.store.getUpload(id);
	}

	public async save(job: UploadJob): Promise<void> {
		await this.store.putUpload(job);
	}
}
