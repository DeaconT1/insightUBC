import { expect } from "chai";
import fs from "fs/promises";
import os from "os";
import path from "path";

import { UploadJobRepository } from "../../src/repositories/UploadJobRepository";
import { DiskStore } from "../../src/storage/DiskStore";
import type { UploadJob } from "../../src/storage/schema";

async function makeRepository(): Promise<UploadJobRepository> {
	const datadir = await fs.mkdtemp(path.join(os.tmpdir(), "upload-job-repo-"));
	const store = new DiskStore(datadir);
	await store.init();
	return new UploadJobRepository(store);
}

function makeJob(overrides: Partial<UploadJob> = {}): UploadJob {
	return {
		id: "upload_123",
		status: "processing",
		kind: "facilities",
		stats: {
			buildings_added: 0,
			buildings_modified: 0,
			rooms_added: 0,
			rooms_modified: 0,
		},
		message: "Processing in progress",
		createdAt: 1,
		updatedAt: 1,
		...overrides,
	};
}

describe("UploadJobRepository", () => {
	it("saves and reads upload jobs by id", async () => {
		const repository = await makeRepository();
		const job = makeJob();

		await repository.save(job);
		const loaded = await repository.getById(job.id);

		expect(loaded).to.deep.equal(job);
	});

	it("returns undefined for a missing upload job", async () => {
		const repository = await makeRepository();

		const loaded = await repository.getById("missing");

		expect(loaded).to.equal(undefined);
	});

	it("persists updated upload job state", async () => {
		const repository = await makeRepository();
		const job = makeJob();

		await repository.save(job);
		await repository.save(
			makeJob({
				status: "completed",
				message: "Dataset processing complete",
				updatedAt: 2,
			})
		);

		const loaded = await repository.getById(job.id);
		expect(loaded).to.deep.equal(
			makeJob({
				status: "completed",
				message: "Dataset processing complete",
				updatedAt: 2,
			})
		);
	});
});
