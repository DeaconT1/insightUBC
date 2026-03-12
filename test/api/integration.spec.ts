/**
 * End-to-end integration tests: datasets upload -> courses/sections/search flow
 */
import { expect } from "chai";
import request from "supertest";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { deflateRawSync } from "zlib";
import { EventEmitter } from "events";

import { createApp } from "../../src/App";

const http = require("http") as typeof import("http");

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

async function waitForV2JobDone(app: any, id: string, timeoutMs = 1000): Promise<any> {
	const deadline = Date.now() + timeoutMs;
	const poll = async (): Promise<any> =>
		request(app)
			.get(`/api/v2/datasets/${id}`)
			.then((res) => {
				const job = res.body;
				if (job?.status && job.status !== "processing") return job;
				if (Date.now() >= deadline) throw new Error(`Job ${id} did not complete within ${timeoutMs}ms`);
				return new Promise<void>((r) => setTimeout(r, 20)).then(async () => poll());
			});
	return poll();
}

function mockGeolocationSuccess(lat = 49.26125, lon = -123.24807): () => void {
	const originalGet = http.get;
	(http as { get: typeof http.get }).get = ((...args: unknown[]) => {
		const callback = args[1] as ((res: unknown) => void) | undefined;
		const req = new EventEmitter() as EventEmitter & {
			destroy: () => void;
			setTimeout: (timeout: number, onTimeout: () => void) => EventEmitter;
		};
		req.destroy = (): void => undefined;
		req.setTimeout = (_timeout: number, _onTimeout: () => void): EventEmitter => req;

		const res = new EventEmitter() as EventEmitter & {
			statusCode: number;
			setEncoding: (encoding: string) => void;
		};
		res.statusCode = 200;
		res.setEncoding = (_encoding: string): void => undefined;

		if (callback) {
			process.nextTick(() => {
				callback(res);
				process.nextTick(() => {
					res.emit("data", JSON.stringify({ lat, lon }));
					res.emit("end");
				});
			});
		}

		return req as unknown as import("http").ClientRequest;
	}) as typeof http.get;

	return () => {
		(http as { get: typeof http.get }).get = originalGet;
	};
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

	it("v2 facilities upload populates buildings and rooms endpoints", async () => {
		const restoreHttp = mockGeolocationSuccess();
		try {
			const buildingPage = "discover.htm";
			const indexHtml = `
				<html lang="en"><body>
						<table class="views-table">
							<tr>
								<td class="views-field-title"><a href="${buildingPage}">DMP Building</a></td>
							<td class="views-field-field-building-code">DMP</td>
							<td class="views-field-field-building-address">6245 Agronomy Road V6T 1Z4</td>
						</tr>
					</table>
				</body></html>
			`;
			const roomHtml = `
				<html lang="en"><body>
					<table class="views-table">
						<tr>
							<td class="views-field-field-room-number"><a href="/rooms/101">101</a></td>
							<td class="views-field-field-room-capacity">120</td>
							<td class="views-field-field-room-furniture">Classroom-Fixed Tablets</td>
							<td class="views-field-field-room-type">Small Group</td>
							<td class="views-field-nothing"><a href="http://example.com/rooms/101">Room link</a></td>
						</tr>
					</table>
				</body></html>
			`;
			const zip = buildZip([
				{ name: "index.htm", data: Buffer.from(indexHtml, "utf8"), method: 0 as const },
				{ name: buildingPage, data: Buffer.from(roomHtml, "utf8"), method: 0 as const },
			]);

			const postRes = await request(app)
				.post("/api/v2/datasets")
				.field("kind", "facilities")
				.attach("archive", zip, { filename: "facilities.zip" })
				.expect(202);

			const job = await waitForV2JobDone(app, postRes.body.id);
			expect(job.status).to.equal("completed");
			expect(job.kind).to.equal("facilities");

			const buildingsRes = await request(app).get("/api/v2/buildings").query({ limit: 100 }).expect(200);
			const dmp = buildingsRes.body.items.find((building: { id: string }) => building.id === "DMP");
			expect(dmp).to.exist;
			expect(dmp.name).to.equal("DMP Building");

			const roomsRes = await request(app).get("/api/v2/buildings/DMP/rooms").query({ limit: 100 }).expect(200);
			const room = roomsRes.body.items.find((item: { id: string }) => item.id === "DMP_101");
			expect(room).to.exist;
			expect(room.seats).to.equal(120);
		} finally {
			restoreHttp();
		}
	});

	it("v2 facilities upload locates the building table when other views-table appears first", async () => {
		const restoreHttp = mockGeolocationSuccess();
		try {
			const buildingPage = "roomlist.htm";
			const indexHtml = `
				<html lang="en"><body>
					<table class="views-table">
						<tr>
							<td class="views-field-field-room-number"><a href="/fake/101">101</a></td>
							<td class="views-field-field-room-capacity">10</td>
							<td class="views-field-field-room-furniture">N/A</td>
							<td class="views-field-field-room-type">N/A</td>
							<td class="views-field-nothing"><a href="http://example.com/fake">fake</a></td>
						</tr>
					</table>
						<table class="views-table">
							<tr>
								<td class="views-field-title">
									<a href="${buildingPage}">Earth Sciences Building</a>
								</td>
								<td class="views-field-field-building-code">ESB</td>
								<td class="views-field-field-building-address">2207 Main Mall V6T 1Z4</td>
						</tr>
					</table>
				</body></html>
			`;
			const roomHtml = `
				<html lang="en"><body>
					<table class="views-table">
						<tr>
							<td class="views-field-field-room-number"><a href="/rooms/201">201</a></td>
							<td class="views-field-field-room-capacity">88</td>
							<td class="views-field-field-room-furniture">Classroom-Movable Tables & Chairs</td>
							<td class="views-field-field-room-type">Open Design General Purpose</td>
							<td class="views-field-nothing"><a href="http://example.com/rooms/201">Room link</a></td>
						</tr>
					</table>
				</body></html>
			`;
			const zip = buildZip([
				{ name: "index.htm", data: Buffer.from(indexHtml, "utf8"), method: 0 as const },
				{ name: buildingPage, data: Buffer.from(roomHtml, "utf8"), method: 0 as const },
			]);

			const postRes = await request(app)
				.post("/api/v2/datasets")
				.field("kind", "facilities")
				.attach("archive", zip, { filename: "facilities-multi-table.zip" })
				.expect(202);

			const job = await waitForV2JobDone(app, postRes.body.id);
			expect(job.status).to.equal("completed");

			const buildingsRes = await request(app).get("/api/v2/buildings").query({ limit: 100 }).expect(200);
			const esb = buildingsRes.body.items.find((building: { id: string }) => building.id === "ESB");
			expect(esb).to.exist;
			expect(esb.name).to.equal("Earth Sciences Building");
		} finally {
			restoreHttp();
		}
	});
});
