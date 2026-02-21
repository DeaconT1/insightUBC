/**
 * End-to-end integration tests: datasets upload -> courses/sections/search flow
 */
import { expect } from "chai";
import request from "supertest";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { deflateRawSync } from "zlib";

import { createApp } from "../../src/App";

type ZipEntry = { name: string; data?: Buffer; method?: 0 | 8 };

function buildZip(entries: ZipEntry[]): Buffer {
	const locals: Buffer[] = [];
	const centrals: Buffer[] = [];
	let offset = 0;

	for (const e of entries) {
		const nameBuf = Buffer.from(e.name, "utf8");
		const isDir = e.name.endsWith("/");
		const method: 0 | 8 = e.method ?? 0;
		const raw = isDir ? Buffer.alloc(0) : (e.data ?? Buffer.alloc(0));
		const comp = method === 8 ? deflateRawSync(raw) : raw;

		const lh = Buffer.alloc(30);
		lh.writeUInt32LE(0x04034b50, 0);
		lh.writeUInt16LE(20, 4);
		lh.writeUInt16LE(0, 6);
		lh.writeUInt16LE(method, 8);
		lh.writeUInt16LE(0, 10);
		lh.writeUInt16LE(0, 12);
		lh.writeUInt32LE(0, 14);
		lh.writeUInt32LE(comp.length, 18);
		lh.writeUInt32LE(raw.length, 22);
		lh.writeUInt16LE(nameBuf.length, 26);
		lh.writeUInt16LE(0, 28);
		const localRecord = Buffer.concat([lh, nameBuf, comp]);
		locals.push(localRecord);

		const ch = Buffer.alloc(46);
		ch.writeUInt32LE(0x02014b50, 0);
		ch.writeUInt16LE(20, 4);
		ch.writeUInt16LE(20, 6);
		ch.writeUInt16LE(0, 8);
		ch.writeUInt16LE(method, 10);
		ch.writeUInt16LE(0, 12);
		ch.writeUInt16LE(0, 14);
		ch.writeUInt32LE(0, 16);
		ch.writeUInt32LE(comp.length, 20);
		ch.writeUInt32LE(raw.length, 24);
		ch.writeUInt16LE(nameBuf.length, 28);
		ch.writeUInt16LE(0, 30);
		ch.writeUInt16LE(0, 32);
		ch.writeUInt16LE(0, 34);
		ch.writeUInt16LE(0, 36);
		ch.writeUInt32LE(isDir ? 0x10 : 0, 38);
		ch.writeUInt32LE(offset, 42);
		centrals.push(Buffer.concat([ch, nameBuf]));
		offset += localRecord.length;
	}

	const centralData = Buffer.concat(centrals);
	const eocd = Buffer.alloc(22);
	eocd.writeUInt32LE(0x06054b50, 0);
	eocd.writeUInt16LE(0, 4);
	eocd.writeUInt16LE(0, 6);
	eocd.writeUInt16LE(entries.length, 8);
	eocd.writeUInt16LE(entries.length, 10);
	eocd.writeUInt32LE(centralData.length, 12);
	eocd.writeUInt32LE(offset, 16);
	eocd.writeUInt16LE(0, 20);

	return Buffer.concat([...locals, centralData, eocd]);
}

async function waitForJobDone(app: any, id: string, timeoutMs = 1000): Promise<any> {
	const deadline = Date.now() + timeoutMs;
	const poll = async (): Promise<any> =>
		request(app)
			.get(`/api/v1/datasets/${id}`)
			.then((res) => {
				const job = res.body;
				if (job?.status && job.status !== "processing") return job;
				if (Date.now() >= deadline) throw new Error(`Job ${id} did not complete within ${timeoutMs}ms`);
				return new Promise<void>((r) => setTimeout(r, 20)).then(async () => poll());
			});
	return poll();
}

describe("Integration: full app flow", () => {
	let datadir: string;
	let app: any;

	beforeEach(async () => {
		datadir = await fs.mkdtemp(path.join(os.tmpdir(), "insightubc-integration-"));
		app = await createApp({ datadir });
	});

	afterEach(async () => {
		await fs.rm(datadir, { recursive: true, force: true });
	});

	it("upload -> courses listed -> sections listed -> search finds data", async () => {
		const courseData = Buffer.from(
			JSON.stringify({
				result: [
					{
						id: "sec_a",
						Course: "310",
						Title: "Software Engineering",
						Professor: "Gregor",
						Subject: "cpsc",
						Section: "001",
						Year: "2024",
						Avg: 85.5,
						Pass: 120,
						Fail: 3,
						Audit: 0,
					},
				],
			}),
			"utf8"
		);
		const zip = buildZip([{ name: "courses/data.json", data: courseData, method: 0 as const }, { name: "courses/" }]);

		const postRes = await request(app)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "data.zip" })
			.expect(202);

		const job = await waitForJobDone(app, postRes.body.id);
		expect(job.status).to.equal("completed");

		// Courses
		const coursesRes = await request(app).get("/api/v1/courses").expect(200);
		const cpsc310 = coursesRes.body.items.find((c: { id: string }) => c.id === "cpsc310");
		expect(cpsc310).to.exist;
		expect(cpsc310.title).to.equal("Software Engineering");

		// Sections
		const sectionsRes = await request(app).get("/api/v1/courses/cpsc310/sections").expect(200);
		expect(sectionsRes.body.items).to.have.lengthOf(1);
		expect(sectionsRes.body.items[0].id).to.equal("sec_a");
		expect(sectionsRes.body.items[0].instructor).to.equal("Gregor");

		// Search
		const searchRes = await request(app)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: {
					WHERE: { GT: { avg: 80 } },
					OPTIONS: { COLUMNS: ["dept", "code", "title", "avg"], ORDER: "avg" },
				},
			})
			.expect(200);

		expect(searchRes.body).to.have.lengthOf(1);
		expect(searchRes.body[0]).to.deep.include({
			dept: "cpsc",
			code: "310",
			title: "Software Engineering",
			avg: 85.5,
		});
	});

	it("upload multiple files merges into same course", async () => {
		const file1 = Buffer.from(
			JSON.stringify({
				result: [
					{
						id: "s1",
						Course: "110",
						Title: "Intro",
						Professor: "A",
						Subject: "cpsc",
						Section: "001",
						Year: "2023",
						Avg: 80,
						Pass: 100,
						Fail: 1,
						Audit: 0,
					},
				],
			}),
			"utf8"
		);
		const file2 = Buffer.from(
			JSON.stringify({
				result: [
					{
						id: "s2",
						Course: "110",
						Title: "Intro to CPSC",
						Professor: "B",
						Subject: "cpsc",
						Section: "002",
						Year: "2024",
						Avg: 82,
						Pass: 100,
						Fail: 0,
						Audit: 0,
					},
				],
			}),
			"utf8"
		);
		const zip = buildZip([
			{ name: "courses/f1.json", data: file1, method: 0 as const },
			{ name: "courses/f2.json", data: file2, method: 0 as const },
			{ name: "courses/" },
		]);

		const postRes = await request(app)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "multi.zip" })
			.expect(202);

		await waitForJobDone(app, postRes.body.id);

		const sectionsRes = await request(app).get("/api/v1/courses/cpsc110/sections").expect(200);
		expect(sectionsRes.body.total).to.equal(2);

		const searchRes = await request(app)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: {
					WHERE: { IS: { dept: "cpsc" } },
					OPTIONS: { COLUMNS: ["dept", "code", "year"] },
				},
			})
			.expect(200);

		expect(searchRes.body).to.have.lengthOf(2);
	});
});
