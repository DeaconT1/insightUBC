import { expect } from "chai";
import fs from "fs/promises";
import os from "os";
import path from "path";
import JSZip from "jszip";

import { EmptyCourseService } from "../../src/services/CourseService";
import { DatasetService } from "../../src/services/DatasetService";
import { EmptySectionService } from "../../src/services/SectionService";
import { DiskStore } from "../../src/storage/DiskStore";

async function makeDatasetService(): Promise<{
	datasetService: DatasetService;
	courseService: EmptyCourseService;
	sectionService: EmptySectionService;
}> {
	const datadir = await fs.mkdtemp(path.join(os.tmpdir(), "dataset-service-"));
	const store = new DiskStore(datadir);
	await store.init();

	const sectionService = new EmptySectionService();
	const courseService = new EmptyCourseService(sectionService);
	return {
		datasetService: new DatasetService(store, courseService, sectionService),
		courseService,
		sectionService,
	};
}

async function waitForJob(datasetService: DatasetService, id: string): Promise<unknown> {
	const poll = async (remainingAttempts: number): Promise<unknown> => {
		const job = await datasetService.getUpload(id);
		if (job?.status !== "processing") {
			return job;
		}
		if (remainingAttempts <= 0) {
			throw new Error(`job ${id} did not finish in time`);
		}

		return new Promise((resolve, reject) => {
			setTimeout(() => {
				void poll(remainingAttempts - 1)
					.then(resolve)
					.catch(reject);
			}, 20);
		});
	};

	return poll(30);
}

describe("DatasetService v2 uploads", () => {
	it("fails facilities upload when index.htm has no building table", async () => {
		const { datasetService } = await makeDatasetService();
		const zip = new JSZip();
		zip.file("index.htm", '<html lang="en"><body><p>no table</p></body></html>');

		const archive = await zip.generateAsync({ type: "nodebuffer" });
		const created = await datasetService.createUpload("facilities", archive);
		const job = (await waitForJob(datasetService, created.id)) as {
			status: string;
			kind: string;
			message: string;
			stats: Record<string, number>;
		};

		expect(created).to.deep.equal({
			id: created.id,
			status: "processing",
			kind: "facilities",
			message: "Dataset accepted for processing",
		});
		expect(job.status).to.equal("failed");
		expect(job.kind).to.equal("facilities");
		expect(job.message).to.equal("No building table found in index.htm");
		expect(job.stats).to.deep.equal({
			buildings_seen: 0,
			buildings_added: 0,
			buildings_modified: 0,
			rooms_seen: 0,
			rooms_added: 0,
			rooms_modified: 0,
		});
	});

	it("fails facilities upload when index.htm cannot be parsed as valid HTML", async () => {
		const { datasetService } = await makeDatasetService();
		const zip = new JSZip();
		zip.file("index.htm", '<html lang="en"><body><a href="broken></body></html>');

		const archive = await zip.generateAsync({ type: "nodebuffer" });
		const created = await datasetService.createUpload("facilities", archive);
		const job = (await waitForJob(datasetService, created.id)) as {
			status: string;
			kind: string;
			message: string;
			stats: Record<string, number>;
		};

		expect(job.status).to.equal("failed");
		expect(job.kind).to.equal("facilities");
		expect(job.message).to.equal("index.htm could not be parsed");
		expect(job.stats).to.deep.equal({
			buildings_seen: 0,
			buildings_added: 0,
			buildings_modified: 0,
			rooms_seen: 0,
			rooms_added: 0,
			rooms_modified: 0,
		});
	});

	it("completes facilities upload with zero records when index.htm has a views-table but no valid building rows", async () => {
		const { datasetService } = await makeDatasetService();
		const zip = new JSZip();
		const roomHref = "/rooms/101";
		const infoHref = "http://example.com/room";
		zip.file(
			"index.htm",
			`
				<html lang="en">
				<body>
					<table class="views-table">
						<tr>
							<td class="views-field-field-room-number"><a href="${roomHref}">101</a></td>
							<td class="views-field-field-room-capacity">120</td>
							<td class="views-field-field-room-furniture">Fixed Tables/Fixed Chairs</td>
							<td class="views-field-field-room-type">Tiered Large Group</td>
							<td class="views-field-nothing"><a href="${infoHref}">More info</a></td>
						</tr>
					</table>
				</body>
			</html>
			`
		);

		const archive = await zip.generateAsync({ type: "nodebuffer" });
		const created = await datasetService.createUpload("facilities", archive);
		const job = (await waitForJob(datasetService, created.id)) as {
			status: string;
			kind: string;
			message: string;
			stats: Record<string, number>;
		};

		expect(job.status).to.equal("completed");
		expect(job.kind).to.equal("facilities");
		expect(job.message).to.equal("Dataset processing complete");
		expect(job.stats).to.deep.equal({
			buildings_seen: 0,
			buildings_added: 0,
			buildings_modified: 0,
			rooms_seen: 0,
			rooms_added: 0,
			rooms_modified: 0,
		});
	});

	it("completes course_offerings upload with course stats", async () => {
		const { datasetService } = await makeDatasetService();
		const zip = new JSZip();
		zip.folder("courses");
		zip.file(
			"courses/one.json",
			JSON.stringify({
				result: [
					{
						id: "s1",
						Course: "110",
						Title: "Intro",
						Professor: "Prof",
						Subject: "cpsc",
						Section: "001",
						Year: "2024",
						Avg: 85,
						Pass: 10,
						Fail: 1,
						Audit: 0,
					},
				],
			})
		);

		const archive = await zip.generateAsync({ type: "nodebuffer" });
		const created = await datasetService.createUpload("course_offerings", archive);
		const job = (await waitForJob(datasetService, created.id)) as {
			status: string;
			kind: string;
			message: string;
			stats: Record<string, number>;
		};

		expect(job.status).to.equal("completed");
		expect(job.kind).to.equal("course_offerings");
		expect(job.message).to.equal("Dataset processing complete");
		expect(job.stats).to.deep.equal({
			files_total: 1,
			files_processed: 1,
			files_skipped: 0,
			courses_seen: 1,
			courses_added: 1,
			courses_modified: 0,
			sections_seen: 1,
			sections_added: 1,
			sections_modified: 0,
		});
	});

	it("processes duplicate section records in one upload so later records can modify existing sections", async () => {
		const { datasetService, sectionService } = await makeDatasetService();
		const zip = new JSZip();
		zip.folder("courses");
		zip.file(
			"courses/dupe.json",
			JSON.stringify({
				result: [
					{
						id: "dup1",
						Course: "110",
						Title: "Intro",
						Professor: "First Prof",
						Subject: "cpsc",
						Section: "001",
						Year: "2024",
						Avg: 85,
						Pass: 10,
						Fail: 1,
						Audit: 0,
					},
					{
						id: "dup1",
						Course: "110",
						Title: "Intro",
						Professor: "Second Prof",
						Subject: "cpsc",
						Section: "001",
						Year: "2024",
						Avg: 91,
						Pass: 11,
						Fail: 2,
						Audit: 0,
					},
				],
			})
		);

		const archive = await zip.generateAsync({ type: "nodebuffer" });
		const created = await datasetService.createUpload("course_offerings", archive);
		const job = (await waitForJob(datasetService, created.id)) as {
			status: string;
			kind: string;
			message: string;
			stats: Record<string, number>;
		};

		expect(job.status).to.equal("completed");
		expect(job.stats).to.deep.equal({
			files_total: 1,
			files_processed: 1,
			files_skipped: 0,
			courses_seen: 1,
			courses_added: 1,
			courses_modified: 0,
			sections_seen: 2,
			sections_added: 1,
			sections_modified: 1,
		});

		const section = await sectionService.getSection("cpsc110", "dup1");
		expect(section).to.deep.include({
			id: "dup1",
			instructor: "Second Prof",
			year: 2024,
			avg: 91,
			pass: 11,
			fail: 2,
			audit: 0,
		});
	});
});
