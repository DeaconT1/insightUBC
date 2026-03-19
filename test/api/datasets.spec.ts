// test/api/datasets.spec.ts
// test/api/datasets.spec.ts
import { expect } from "chai";
import { EventEmitter } from "events";
import request from "supertest";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { deflateRawSync } from "zlib";

import { createApp } from "../../src/App";

const http = require("http") as typeof import("http");

const ACCEPTED_MESSAGE = "Dataset accepted for processing";
const PROCESSING_MESSAGE = "Processing in progress";
const COMPLETE_MESSAGE = "Dataset processing complete";
const FAILED_ZIP_MESSAGE = "Data is not in a valid zip format";
const FAILED_ROOT_MESSAGE = "Missing root courses directory";

type ZipEntry = {
	name: string;
	data?: Buffer;
	method?: 0 | 8; // 0 store, 8 deflate
};

/**
 * Minimal ZIP builder (central directory + local headers) supporting:
 * - stored (method 0) and deflate (method 8)
 * Enough for our ZipReader (which parses central dir).
 */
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

		// Local file header
		const lh = Buffer.alloc(30);
		lh.writeUInt32LE(0x04034b50, 0);
		lh.writeUInt16LE(20, 4);
		lh.writeUInt16LE(0, 6);
		lh.writeUInt16LE(method, 8);
		lh.writeUInt16LE(0, 10);
		lh.writeUInt16LE(0, 12);
		lh.writeUInt32LE(0, 14); // crc32 ignored by reader
		lh.writeUInt32LE(comp.length, 18);
		lh.writeUInt32LE(raw.length, 22);
		lh.writeUInt16LE(nameBuf.length, 26);
		lh.writeUInt16LE(0, 28);

		const localRecord = Buffer.concat([lh, nameBuf, comp]);
		locals.push(localRecord);

		// Central directory header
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

		const centralRecord = Buffer.concat([ch, nameBuf]);
		centrals.push(centralRecord);

		offset += localRecord.length;
	}

	const centralStart = offset;
	const centralData = Buffer.concat(centrals);

	// EOCD
	const eocd = Buffer.alloc(22);
	eocd.writeUInt32LE(0x06054b50, 0);
	eocd.writeUInt16LE(0, 4);
	eocd.writeUInt16LE(0, 6);
	eocd.writeUInt16LE(entries.length, 8);
	eocd.writeUInt16LE(entries.length, 10);
	eocd.writeUInt32LE(centralData.length, 12);
	eocd.writeUInt32LE(centralStart, 16);
	eocd.writeUInt16LE(0, 20);

	return Buffer.concat([...locals, centralData, eocd]);
}

function minimalValidCoursesZip(): Buffer {
	// Must contain "courses/" path prefix. Directory entry is enough.
	return buildZip([{ name: "courses/" }]);
}

function courseFileOneRecord(overrides?: Partial<Record<string, unknown>>): Buffer {
	const obj = {
		result: [
			{
				id: "sec_001",
				Course: "110",
				Title: "Intro",
				Professor: "",
				Subject: "cpsc",
				Section: "001",
				Year: "2020",
				Avg: 85.5,
				Pass: 100,
				Fail: 1,
				Audit: 0,
				...overrides,
			},
		],
	};
	return Buffer.from(JSON.stringify(obj), "utf8");
}

/** Assignment-spec data format: result array with Title, Section, Subject, Course, Year, Avg, Pass, Fail, Audit, Professor, id (extra keys ignored). */
function assignmentStyleCourseFile(): Buffer {
	const obj = {
		result: [
			{
				tier_eighty_five: 0,
				tier_ninety: 0,
				Title: "teach adult",
				Section: "001",
				Detail: "",
				tier_seventy_two: 0,
				Other: 0,
				Low: 50,
				id: "11384",
				Year: "1900",
				Course: "110",
				Session: "w",
				Pass: 2,
				Fail: 0,
				Avg: 56.5,
				Campus: "ubc",
				Subject: "adhe",
				Professor: "",
				Audit: 0,
			},
		],
	};
	return Buffer.from(JSON.stringify(obj), "utf8");
}

async function requestGetJob(appServer: any, id: string): Promise<any> {
	return request(appServer)
		.get(`/api/v1/datasets/${id}`)
		.then((r) => r.body);
}

async function waitForJobDone(appServer: any, id: string, timeoutMs = 800, intervalMs = 10): Promise<any> {
	return new Promise((resolve, reject) => {
		const started = Date.now();

		const timer = setInterval(() => {
			void requestGetJob(appServer, id)
				.then((job) => {
					if (job?.status && job.status !== "processing") {
						clearInterval(timer);
						resolve(job);
						return;
					}

					if (Date.now() - started >= timeoutMs) {
						clearInterval(timer);
						resolve(job); // give last snapshot for debugging
					}
				})
				.catch((err) => {
					clearInterval(timer);
					reject(err);
				});
		}, intervalMs);
	});
}

async function requestGetJobV2(appServer: any, id: string): Promise<any> {
	return request(appServer)
		.get(`/api/v2/datasets/${id}`)
		.then((r) => r.body);
}

async function waitForJobDoneV2(appServer: any, id: string, timeoutMs = 800, intervalMs = 10): Promise<any> {
	return new Promise((resolve, reject) => {
		const started = Date.now();

		const timer = setInterval(() => {
			void requestGetJobV2(appServer, id)
				.then((job) => {
					if (job?.status && job.status !== "processing") {
						clearInterval(timer);
						resolve(job);
						return;
					}

					if (Date.now() - started >= timeoutMs) {
						clearInterval(timer);
						resolve(job);
					}
				})
				.catch((err) => {
					clearInterval(timer);
					reject(err);
				});
		}, intervalMs);
	});
}

describe("POST /api/v1/datasets", () => {
	let datadir: string;
	let appServer: any;

	beforeEach(async () => {
		datadir = await fs.mkdtemp(path.join(os.tmpdir(), "insightubc-test-"));
		appServer = await createApp({ datadir });
	});

	afterEach(async () => {
		await fs.rm(datadir, { recursive: true, force: true });
	});

	it("422 when kind is missing and archive is missing (spec: exact structure)", async () => {
		const res = await request(appServer).post("/api/v1/datasets").expect(422);

		expect(res.body).to.deep.equal({
			error: "Validation failed",
			fields: {
				kind: "required but missing",
				archive: "required but missing",
			},
		});
		expect(Object.keys(res.body)).to.have.members(["error", "fields"]);
	});

	it("422 fields object only contains kind and/or archive with spec message strings", async () => {
		const res = await request(appServer).post("/api/v1/datasets").field("kind", "course_offerings").expect(422);

		expect(res.body.error).to.equal("Validation failed");
		expect(res.body.fields).to.be.an("object");
		expect(res.body.fields.archive).to.equal("required but missing");
		for (const k of Object.keys(res.body.fields)) {
			expect(["kind", "archive"]).to.include(k);
		}
	});

	it("422 when kind is missing but archive is present (spec: still kind expected...)", async () => {
		const zip = minimalValidCoursesZip();

		const res = await request(appServer)
			.post("/api/v1/datasets")
			.attach("archive", zip, { filename: "courses.zip" })
			.expect(422);

		expect(res.body).to.have.property("error", "Validation failed");
		expect(res.body.fields).to.have.property("kind", "required but missing");
		expect(res.body.fields).to.not.have.property("archive");
	});

	it("422 response has only error and fields (no extra top-level keys)", async () => {
		const res = await request(appServer).post("/api/v1/datasets").expect(422);

		expect(res.body).to.have.keys("error", "fields");
	});

	it("422 when kind is wrong", async () => {
		const res = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offering") // missing s
			.attach("archive", Buffer.from("not empty"), { filename: "x.zip" })
			.expect(422);

		expect(res.body).to.have.property("error", "Validation failed");
		expect(res.body.fields).to.have.property("kind", "expected to be course_offerings");
	});

	it("422 when archive is missing", async () => {
		const res = await request(appServer).post("/api/v1/datasets").field("kind", "course_offerings").expect(422);

		expect(res.body).to.have.property("error", "Validation failed");
		expect(res.body.fields).to.have.property("archive", "required but missing");
	});

	it("422 when archive is empty", async () => {
		const res = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", Buffer.alloc(0), { filename: "empty.zip" })
			.expect(422);

		expect(res.body).to.have.property("error", "Validation failed");
		expect(res.body.fields).to.have.property("archive", "expected non-empty file");
	});

	it("422 when kind is empty string", async () => {
		const zip = minimalValidCoursesZip();
		const res = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "")
			.attach("archive", zip, { filename: "x.zip" })
			.expect(422);

		expect(res.body.fields.kind).to.equal("expected to be course_offerings");
	});

	it("422 when kind is wrong case (Course_offerings)", async () => {
		const zip = minimalValidCoursesZip();
		const res = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "Course_offerings")
			.attach("archive", zip, { filename: "x.zip" })
			.expect(422);

		expect(res.body.fields.kind).to.equal("expected to be course_offerings");
	});

	it("422 when kind is non-string (number sent as field)", async () => {
		const zip = minimalValidCoursesZip();
		const res = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "123")
			.attach("archive", zip, { filename: "x.zip" })
			.expect(422);

		expect(res.body.fields.kind).to.equal("expected to be course_offerings");
	});

	it("422 when only kind is sent (no archive field) yields archive error", async () => {
		const res = await request(appServer).post("/api/v1/datasets").field("kind", "course_offerings").expect(422);

		expect(res.body.fields).to.have.property("archive", "required but missing");
	});

	it("422 fields values are exactly spec strings", async () => {
		const res = await request(appServer).post("/api/v1/datasets").expect(422);
		expect(res.body.fields.kind).to.equal("required but missing");
		expect(res.body.fields.archive).to.equal("required but missing");
	});

	it("202 response has only id, status, kind, message (no extra keys)", async () => {
		const zip = minimalValidCoursesZip();
		const res = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "x.zip" })
			.expect(202);

		expect(res.body).to.have.keys("id", "status", "kind", "message");
		expect(res.body.status).to.equal("processing");
		expect(res.body.kind).to.equal("course_offerings");
		expect(res.body.message).to.equal(ACCEPTED_MESSAGE);
		expect(res.body.id).to.match(/^upload_[a-f0-9]+$/);
	});

	it("202 response Content-Type is application/json", async () => {
		const zip = minimalValidCoursesZip();
		const res = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "x.zip" })
			.expect(202);

		expect(res.headers["content-type"]).to.match(/application\/json/);
	});

	it("202 when kind is correct and archive is non-empty", async () => {
		const zip = minimalValidCoursesZip();

		const res = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "courses.zip" })
			.expect(202);

		expect(res.body).to.have.property("id");
		expect(res.body).to.deep.include({
			status: "processing",
			kind: "course_offerings",
			message: ACCEPTED_MESSAGE,
		});
	});

	it("GET /api/v1/datasets/:id returns a job with correct shape + message enum", async () => {
		const zip = minimalValidCoursesZip();

		const postRes = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "courses.zip" })
			.expect(202);

		const id = postRes.body.id as string;

		const getRes = await request(appServer).get(`/api/v1/datasets/${id}`).expect(200);

		expect(getRes.body).to.have.property("id", id);
		expect(getRes.body).to.have.property("kind", "course_offerings");
		expect(getRes.body).to.have.property("status");
		expect(getRes.body).to.have.property("message");
		expect([PROCESSING_MESSAGE, COMPLETE_MESSAGE, FAILED_ZIP_MESSAGE, FAILED_ROOT_MESSAGE]).to.include(
			getRes.body.message
		);
		expect(getRes.body).to.have.property("stats");
	});

	it("GET /api/v1/datasets/:id returns only course_offerings stats keys", async () => {
		const zip = buildZip([
			{ name: "courses/one.json", data: courseFileOneRecord(), method: 0 as const },
			{ name: "courses/" },
		]);

		const postRes = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "courses.zip" })
			.expect(202);

		const job = await waitForJobDone(appServer, postRes.body.id);
		expect(job.stats).to.have.keys(
			"files_total",
			"files_processed",
			"files_skipped",
			"courses_seen",
			"courses_added",
			"courses_modified",
			"sections_seen",
			"sections_added",
			"sections_modified"
		);
	});

	it("GET returns 404 when id does not exist", async () => {
		const res = await request(appServer).get("/api/v1/datasets/upload_nonexistent").expect(404);

		expect(res.body).to.deep.equal({
			error: "Not found",
			message: "no dataset with id 'upload_nonexistent'",
		});
	});

	it("POST accepts but job becomes failed when archive is not a valid zip (status=failed + message)", async () => {
		const postRes = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", Buffer.from("definitely not a zip"), { filename: "x.zip" })
			.expect(202);

		const id = postRes.body.id as string;

		const job = await waitForJobDone(appServer, id);
		expect(job).to.have.property("status", "failed");
		expect(job).to.have.property("kind", "course_offerings");
		expect(job).to.have.property("message", FAILED_ZIP_MESSAGE);
	});

	it("POST accepts but job becomes failed when zip has no root courses/ directory", async () => {
		const zip = buildZip([{ name: "other/file.json", data: Buffer.from("{}") }]);

		const postRes = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "no-courses.zip" })
			.expect(202);

		const id = postRes.body.id as string;

		const job = await waitForJobDone(appServer, id);
		expect(job).to.have.property("status", "failed");
		expect(job).to.have.property("message", FAILED_ROOT_MESSAGE);
	});

	it("completed stats: counts processed vs skipped files under courses/", async () => {
		const good = { name: "courses/good.json", data: courseFileOneRecord(), method: 0 as const };
		const bad = { name: "courses/bad.json", data: Buffer.from("{not json", "utf8"), method: 0 as const };
		const zip = buildZip([good, bad, { name: "courses/" }]);

		const postRes = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "mix.zip" })
			.expect(202);

		const id = postRes.body.id as string;

		const job = await waitForJobDone(appServer, id);
		expect(job.status).to.equal("completed");
		expect(job.message).to.equal(COMPLETE_MESSAGE);

		expect(job.stats.files_total).to.equal(2);
		expect(job.stats.files_processed).to.equal(1);
		expect(job.stats.files_skipped).to.equal(1);

		expect(job.stats.courses_seen).to.equal(1);
		expect(job.stats.sections_seen).to.equal(1);
		expect(job.stats.courses_added).to.equal(1);
		expect(job.stats.sections_added).to.equal(1);
	});

	it("skips file under courses/ when JSON lacks result property", async () => {
		const noResult = { name: "courses/noresult.json", data: Buffer.from(JSON.stringify({ x: 1 })), method: 0 as const };
		const zip = buildZip([noResult, { name: "courses/" }]);

		const postRes = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "noresult.zip" })
			.expect(202);

		const id = postRes.body.id as string;

		const job = await waitForJobDone(appServer, id);
		expect(job.status).to.equal("completed");

		expect(job.stats.files_total).to.equal(1);
		expect(job.stats.files_processed).to.equal(0);
		expect(job.stats.files_skipped).to.equal(1);
		expect(job.stats.courses_seen).to.equal(0);
		expect(job.stats.sections_seen).to.equal(0);
	});

	it("skips record when a required field is missing (file still processed)", async () => {
		const missingId = {
			name: "courses/missing.json",
			data: courseFileOneRecord({ id: undefined }),
			method: 0 as const,
		};
		const zip = buildZip([missingId, { name: "courses/" }]);

		const postRes = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "missing.zip" })
			.expect(202);

		const id = postRes.body.id as string;

		const job = await waitForJobDone(appServer, id);
		expect(job.status).to.equal("completed");

		expect(job.stats.files_total).to.equal(1);
		expect(job.stats.files_processed).to.equal(1);
		expect(job.stats.files_skipped).to.equal(0);

		// record skipped -> seen remains 0
		expect(job.stats.courses_seen).to.equal(0);
		expect(job.stats.sections_seen).to.equal(0);
	});

	it("skips record when a string field has the wrong type", async () => {
		const wrongType = {
			name: "courses/wrong-type.json",
			data: courseFileOneRecord({ Professor: 123 }),
			method: 0 as const,
		};
		const zip = buildZip([wrongType, { name: "courses/" }]);

		const postRes = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "wrong-type.zip" })
			.expect(202);

		const id = postRes.body.id as string;
		const job = await waitForJobDone(appServer, id);
		expect(job.status).to.equal("completed");
		expect(job.stats.files_total).to.equal(1);
		expect(job.stats.files_processed).to.equal(1);
		expect(job.stats.files_skipped).to.equal(0);
		expect(job.stats.courses_seen).to.equal(0);
		expect(job.stats.sections_seen).to.equal(0);
	});

	it("year parsing: Section='overall' => year=1900 should be accepted (record counted)", async () => {
		const overall = {
			name: "courses/overall.json",
			data: courseFileOneRecord({ Section: "overall", Year: "2010" }), // year string ignored for overall
			method: 0 as const,
		};
		const zip = buildZip([overall, { name: "courses/" }]);

		const postRes = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "overall.zip" })
			.expect(202);

		const id = postRes.body.id as string;

		const job = await waitForJobDone(appServer, id);
		expect(job.status).to.equal("completed");
		expect(job.stats.files_processed).to.equal(1);
		expect(job.stats.courses_seen).to.equal(1);
		expect(job.stats.sections_seen).to.equal(1);
	});

	it("parses assignment-spec JSON format (result array with Title, Section, Subject, Course, etc.; extra keys ignored)", async () => {
		const zip = buildZip([
			{ name: "courses/adhe.json", data: assignmentStyleCourseFile(), method: 0 as const },
			{ name: "courses/" },
		]);

		const postRes = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "assignment-format.zip" })
			.expect(202);

		const id = postRes.body.id as string;
		const job = await waitForJobDone(appServer, id);
		expect(job.status).to.equal("completed");
		expect(job.stats.files_processed).to.equal(1);
		expect(job.stats.courses_seen).to.equal(1);
		expect(job.stats.sections_seen).to.equal(1);

		const coursesRes = await request(appServer).get("/api/v1/courses").query({ limit: 100 }).expect(200);
		const adhe = coursesRes.body.items.find((c: { id: string }) => c.id === "adhe110");
		expect(adhe).to.exist;
		expect(adhe.title).to.equal("teach adult");

		const searchRes = await request(appServer)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: { WHERE: { IS: { dept: "adhe" } }, OPTIONS: { COLUMNS: ["dept", "code", "title"] } },
			})
			.expect(200);
		expect(searchRes.body).to.deep.include({ dept: "adhe", code: "110", title: "teach adult" });
	});

	it("supports deflated (method=8) course file content", async () => {
		const goodDeflated = {
			name: "courses/good.json",
			data: courseFileOneRecord(),
			method: 8 as const,
		};
		const zip = buildZip([goodDeflated, { name: "courses/" }]);

		const postRes = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "deflate.zip" })
			.expect(202);

		const id = postRes.body.id as string;

		const job = await waitForJobDone(appServer, id);
		expect(job.status).to.equal("completed");
		expect(job.message).to.equal(COMPLETE_MESSAGE);

		expect(job.stats.files_total).to.equal(1);
		expect(job.stats.files_processed).to.equal(1);
		expect(job.stats.files_skipped).to.equal(0);

		expect(job.stats.courses_seen).to.equal(1);
		expect(job.stats.sections_seen).to.equal(1);
	});

	it("processes course files nested under subdirectories inside courses/", async () => {
		const nestedCourseFile = {
			name: "courses/2024/term1/offering.json",
			data: courseFileOneRecord({
				id: "nested_001",
				Subject: "stat",
				Course: "200",
				Title: "Nested Data",
			}),
			method: 0 as const,
		};
		const zip = buildZip([
			nestedCourseFile,
			{ name: "courses/" },
			{ name: "courses/2024/" },
			{ name: "courses/2024/term1/" },
		]);

		const postRes = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "nested-courses.zip" })
			.expect(202);

		const id = postRes.body.id as string;
		const job = await waitForJobDone(appServer, id);
		expect(job.status).to.equal("completed");
		expect(job.stats.files_total).to.equal(1);
		expect(job.stats.files_processed).to.equal(1);
		expect(job.stats.files_skipped).to.equal(0);
		expect(job.stats.courses_seen).to.equal(1);
		expect(job.stats.sections_seen).to.equal(1);

		const courseRes = await request(appServer).get("/api/v1/courses/stat200").expect(200);
		expect(courseRes.body).to.deep.include({
			id: "stat200",
			title: "Nested Data",
			dept: "stat",
			code: "200",
		});
	});

	// -------------------------
	// Integration: upload -> courses/sections/search
	// -------------------------

	it("after upload, GET /courses returns created course", async () => {
		const data = courseFileOneRecord({ Subject: "cpsc", Course: "310", Title: "Intro to SE" });
		const zip = buildZip([{ name: "courses/one.json", data, method: 0 as const }, { name: "courses/" }]);

		const postRes = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "courses.zip" })
			.expect(202);

		await waitForJobDone(appServer, postRes.body.id);

		const res = await request(appServer).get("/api/v1/courses").expect(200);
		expect(res.body.total).to.be.at.least(1);
		const cpsc310 = res.body.items.find((c: { id: string }) => c.id === "cpsc310");
		expect(cpsc310).to.exist;
		expect(cpsc310.title).to.equal("Intro to SE");
		expect(cpsc310.dept).to.equal("cpsc");
		expect(cpsc310.code).to.equal("310");
	});

	it("after upload, GET /courses/:id/sections returns created section", async () => {
		const data = courseFileOneRecord({
			id: "sec_xyz",
			Subject: "math",
			Course: "101",
			Professor: "Dr. Smith",
			Year: "2023",
		});
		const zip = buildZip([{ name: "courses/one.json", data, method: 0 as const }, { name: "courses/" }]);

		const postRes = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "courses.zip" })
			.expect(202);

		await waitForJobDone(appServer, postRes.body.id);

		const res = await request(appServer).get("/api/v1/courses/math101/sections").expect(200);
		expect(res.body.total).to.be.at.least(1);
		const sec = res.body.items.find((s: { id: string }) => s.id === "sec_xyz");
		expect(sec).to.exist;
		expect(sec.instructor).to.equal("Dr. Smith");
		expect(sec.year).to.equal(2023);
	});

	it("after upload, POST /search returns uploaded data", async () => {
		const data = courseFileOneRecord({
			Subject: "eosc",
			Course: "100",
			Title: "Earth Science",
			Professor: "Prof. Jones",
			Year: "2024",
			Avg: 88.5,
		});
		const zip = buildZip([{ name: "courses/one.json", data, method: 0 as const }, { name: "courses/" }]);

		const postRes = await request(appServer)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "courses.zip" })
			.expect(202);

		await waitForJobDone(appServer, postRes.body.id);

		const res = await request(appServer)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: {
					WHERE: { IS: { dept: "eosc" } },
					OPTIONS: { COLUMNS: ["dept", "code", "title", "instructor", "year", "avg"] },
				},
			})
			.expect(200);

		expect(res.body).to.have.lengthOf(1);
		expect(res.body[0]).to.deep.include({
			dept: "eosc",
			code: "100",
			title: "Earth Science",
			instructor: "Prof. Jones",
			year: 2024,
			avg: 88.5,
		});
	});
});

describe("POST /api/v2/datasets", () => {
	let datadir: string;
	let appServer: any;

	beforeEach(async () => {
		datadir = await fs.mkdtemp(path.join(os.tmpdir(), "insightubc-test-v2-"));
		appServer = await createApp({ datadir });
	});

	afterEach(async () => {
		await fs.rm(datadir, { recursive: true, force: true });
	});

	it("422 when kind is invalid for the v2 enum", async () => {
		const res = await request(appServer)
			.post("/api/v2/datasets")
			.field("kind", "sections")
			.attach("archive", Buffer.from("not empty"), { filename: "x.zip" })
			.expect(422);

		expect(res.body).to.deep.equal({
			error: "Validation failed",
			fields: {
				kind: "expected to be course_offerings or facilities",
			},
		});
	});

	it("202 accepts facilities uploads and returns the v2 response shape", async () => {
		const zip = buildZip([{ name: "index.htm", data: Buffer.from("<html></html>", "utf8"), method: 0 as const }]);
		const res = await request(appServer)
			.post("/api/v2/datasets")
			.field("kind", "facilities")
			.attach("archive", zip, { filename: "facilities.zip" })
			.expect(202);

		expect(res.body).to.have.keys("id", "status", "kind", "message");
		expect(res.body.status).to.equal("processing");
		expect(res.body.kind).to.equal("facilities");
		expect(res.body.message).to.equal(ACCEPTED_MESSAGE);
	});

	it("POST /api/v2/datasets accepts invalid facilities zip and the job later fails asynchronously", async () => {
		const postRes = await request(appServer)
			.post("/api/v2/datasets")
			.field("kind", "facilities")
			.attach("archive", Buffer.from("definitely not a zip"), { filename: "bad.zip" })
			.expect(202);

		const job = await waitForJobDoneV2(appServer, postRes.body.id);
		expect(job).to.have.property("status", "failed");
		expect(job).to.have.property("kind", "facilities");
		expect(job).to.have.property("message", FAILED_ZIP_MESSAGE);
	});

	it("POST /api/v2/datasets accepts facilities zip without index and the job later fails asynchronously", async () => {
		const zip = buildZip([{ name: "rooms/one.htm", data: Buffer.from("<html></html>", "utf8"), method: 0 as const }]);

		const postRes = await request(appServer)
			.post("/api/v2/datasets")
			.field("kind", "facilities")
			.attach("archive", zip, { filename: "missing-index.zip" })
			.expect(202);

		const job = await waitForJobDoneV2(appServer, postRes.body.id);
		expect(job).to.have.property("status", "failed");
		expect(job).to.have.property("kind", "facilities");
		expect(job).to.have.property("message", "Missing index.htm file");
	});

	it("GET /api/v2/datasets/:id returns only facilities stats keys", async () => {
		const zip = buildZip([{ name: "index.htm", data: Buffer.from("<html></html>", "utf8"), method: 0 as const }]);

		const postRes = await request(appServer)
			.post("/api/v2/datasets")
			.field("kind", "facilities")
			.attach("archive", zip, { filename: "facilities.zip" })
			.expect(202);

		const job = await waitForJobDoneV2(appServer, postRes.body.id);
		expect(job.stats).to.have.keys(
			"buildings_seen",
			"buildings_added",
			"buildings_modified",
			"rooms_seen",
			"rooms_added",
			"rooms_modified"
		);
	});

	it("GET /api/v2/datasets/:id returns only course_offerings stats keys for v2 course uploads", async () => {
		const zip = buildZip([
			{ name: "courses/one.json", data: courseFileOneRecord(), method: 0 as const },
			{ name: "courses/" },
		]);

		const postRes = await request(appServer)
			.post("/api/v2/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "courses.zip" })
			.expect(202);

		const job = await waitForJobDoneV2(appServer, postRes.body.id);
		expect(job.stats).to.have.keys(
			"files_total",
			"files_processed",
			"files_skipped",
			"courses_seen",
			"courses_added",
			"courses_modified",
			"sections_seen",
			"sections_added",
			"sections_modified"
		);
	});

	it("uploaded facilities are immediately visible through buildings and search endpoints", async () => {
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

			setTimeout(() => {
				if (callback) callback(res);
				res.emit("data", JSON.stringify({ lat: 49.26125, lon: -123.24807 }));
				res.emit("end");
			}, 0);

			return req as unknown as import("http").ClientRequest;
		}) as typeof http.get;

		try {
			const zip = buildZip([
				{
					name: "index.htm",
					data: Buffer.from(
						`
							<html lang="en"><body>
								<table class="views-table">
									<tr>
										<td class="views-field-title">
											<a href="./campus/DMP.htm">Hugh Dempster Pavilion</a>
										</td>
										<td class="views-field-field-building-code">DMP</td>
										<td class="views-field-field-building-address">6245 Agronomy Road V6T 1Z4</td>
									</tr>
								</table>
							</body></html>
						`,
						"utf8"
					),
					method: 0 as const,
				},
				{
					name: "campus/DMP.htm",
					data: Buffer.from(
						`
							<html lang="en"><body>
								<table class="views-table">
									<tr>
										<td class="views-field-field-room-number"><a href="http://example.com/room-page">110</a></td>
										<td class="views-field-field-room-capacity">120</td>
										<td class="views-field-field-room-furniture">Fixed Tables/Movable Chairs</td>
										<td class="views-field-field-room-type">Tiered Large Group</td>
										<td class="views-field-nothing"><a href="http://example.com/dmp110">Room details</a></td>
									</tr>
								</table>
							</body></html>
						`,
						"utf8"
					),
					method: 0 as const,
				},
			]);

			const postRes = await request(appServer)
				.post("/api/v2/datasets")
				.field("kind", "facilities")
				.attach("archive", zip, { filename: "facilities.zip" })
				.expect(202);

			const job = await waitForJobDoneV2(appServer, postRes.body.id);
			expect(job).to.have.property("status", "completed");

			const buildingsRes = await request(appServer).get("/api/v2/buildings").expect(200);
			expect(buildingsRes.body.items).to.deep.include({
				id: "DMP",
				name: "Hugh Dempster Pavilion",
				address: "6245 Agronomy Road V6T 1Z4",
				lat: 49.26125,
				lon: -123.24807,
				links: {
					self: "/api/v2/buildings/DMP",
					rooms: "/api/v2/buildings/DMP/rooms",
				},
			});

			const roomsRes = await request(appServer).get("/api/v2/buildings/DMP/rooms").expect(200);
			expect(roomsRes.body.items).to.deep.include({
				id: "DMP_110",
				building: "DMP",
				number: "110",
				seats: 120,
				type: "Tiered Large Group",
				furniture: "Fixed Tables/Movable Chairs",
				href: "http://example.com/dmp110",
				links: {
					self: "/api/v2/buildings/DMP/rooms/DMP_110",
					building: "/api/v2/buildings/DMP",
				},
			});

			const searchRes = await request(appServer)
				.post("/api/v2/search")
				.send({
					kind: "facilities",
					query: {
						WHERE: { IS: { building: "DMP" } },
						OPTIONS: { COLUMNS: ["name", "building", "number", "seats"] },
					},
				})
				.expect(200);

			expect(searchRes.body).to.deep.equal([
				{
					name: "Hugh Dempster Pavilion",
					building: "DMP",
					number: "110",
					seats: 120,
				},
			]);
		} finally {
			(http as { get: typeof http.get }).get = originalGet;
		}
	});
});
