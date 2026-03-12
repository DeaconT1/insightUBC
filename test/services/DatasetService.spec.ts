import { expect } from "chai";
import fs from "fs/promises";
import os from "os";
import path from "path";
import JSZip from "jszip";
import { deflateRawSync } from "zlib";

import { EmptyCourseService } from "../../src/services/CourseService";
import { DatasetService } from "../../src/services/DatasetService";
import { EmptySectionService } from "../../src/services/SectionService";
import { DiskStore } from "../../src/storage/DiskStore";

async function makeDatasetService(): Promise<DatasetService> {
	const datadir = await fs.mkdtemp(path.join(os.tmpdir(), "dataset-service-"));
	const store = new DiskStore(datadir);
	await store.init();

	const sectionService = new EmptySectionService();
	const courseService = new EmptyCourseService(sectionService);
	return new DatasetService(store, courseService, sectionService);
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

type ZipEntry = {
	name: string;
	data?: Buffer;
	method?: 0 | 8;
};

function buildZip(entries: ZipEntry[]): Buffer {
	const locals: Buffer[] = [];
	const centrals: Buffer[] = [];
	let offset = 0;

	for (const entry of entries) {
		const nameBuf = Buffer.from(entry.name, "utf8");
		const isDir = entry.name.endsWith("/");
		const method = entry.method ?? 0;
		const raw = isDir ? Buffer.alloc(0) : (entry.data ?? Buffer.alloc(0));
		const comp = method === 8 ? deflateRawSync(raw) : raw;

		const localHeader = Buffer.alloc(30);
		localHeader.writeUInt32LE(0x04034b50, 0);
		localHeader.writeUInt16LE(20, 4);
		localHeader.writeUInt16LE(0, 6);
		localHeader.writeUInt16LE(method, 8);
		localHeader.writeUInt32LE(comp.length, 18);
		localHeader.writeUInt32LE(raw.length, 22);
		localHeader.writeUInt16LE(nameBuf.length, 26);

		const localRecord = Buffer.concat([localHeader, nameBuf, comp]);
		locals.push(localRecord);

		const centralHeader = Buffer.alloc(46);
		centralHeader.writeUInt32LE(0x02014b50, 0);
		centralHeader.writeUInt16LE(20, 4);
		centralHeader.writeUInt16LE(20, 6);
		centralHeader.writeUInt16LE(method, 10);
		centralHeader.writeUInt32LE(comp.length, 20);
		centralHeader.writeUInt32LE(raw.length, 24);
		centralHeader.writeUInt16LE(nameBuf.length, 28);
		centralHeader.writeUInt32LE(isDir ? 0x10 : 0, 38);
		centralHeader.writeUInt32LE(offset, 42);

		centrals.push(Buffer.concat([centralHeader, nameBuf]));
		offset += localRecord.length;
	}

	const centralData = Buffer.concat(centrals);
	const eocd = Buffer.alloc(22);
	eocd.writeUInt32LE(0x06054b50, 0);
	eocd.writeUInt16LE(entries.length, 8);
	eocd.writeUInt16LE(entries.length, 10);
	eocd.writeUInt32LE(centralData.length, 12);
	eocd.writeUInt32LE(offset, 16);

	return Buffer.concat([...locals, centralData, eocd]);
}

describe("DatasetService v2 uploads", () => {
	it("fails facilities upload when index.htm has no building table", async () => {
		const datasetService = await makeDatasetService();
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
		const datasetService = await makeDatasetService();
		const zip = new JSZip();
		zip.file("index.htm", '<html lang=\"en\"><body><a href=\"broken></body></html>');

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
		const datasetService = await makeDatasetService();
		const zip = new JSZip();
		zip.file(
			"index.htm",
			`
				<html lang="en">
				<body>
					<table class="views-table">
						<tr>
							<td class="views-field-field-room-number"><a href="/rooms/101">101</a></td>
							<td class="views-field-field-room-capacity">120</td>
							<td class="views-field-field-room-furniture">Fixed Tables/Fixed Chairs</td>
							<td class="views-field-field-room-type">Tiered Large Group</td>
							<td class="views-field-nothing"><a href="http://example.com/room">More info</a></td>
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
		const datasetService = await makeDatasetService();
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

	it("accepts course_offerings upload when files exist under courses/ without an explicit directory entry", async () => {
		const datasetService = await makeDatasetService();
		const archive = buildZip([
			{
				name: "courses/one.json",
				data: Buffer.from(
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
					}),
					"utf8"
				),
			},
		]);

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

	it("fails course_offerings upload when there is no top-level courses/ path", async () => {
		const datasetService = await makeDatasetService();
		const archive = buildZip([
			{
				name: "notcourses/one.json",
				data: Buffer.from(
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
					}),
					"utf8"
				),
			},
		]);

		const created = await datasetService.createUpload("course_offerings", archive);
		const job = (await waitForJob(datasetService, created.id)) as {
			status: string;
			kind: string;
			message: string;
			stats: Record<string, number>;
		};

		expect(job.status).to.equal("failed");
		expect(job.kind).to.equal("course_offerings");
		expect(job.message).to.equal("Missing root courses directory");
		expect(job.stats).to.deep.equal({
			files_total: 0,
			files_processed: 0,
			files_skipped: 0,
			courses_seen: 0,
			courses_added: 0,
			courses_modified: 0,
			sections_seen: 0,
			sections_added: 0,
			sections_modified: 0,
		});
	});
});
