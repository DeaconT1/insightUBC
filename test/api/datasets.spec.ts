import { expect } from "chai";
import request from "supertest";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { deflateRawSync } from "zlib";

import { createApp } from "../../src/App";

const ACCEPTED_MESSAGE = "Dataset accepted for processing";
const PROCESSING_MESSAGE = "Processing in progress";
const COMPLETE_MESSAGE = "Dataset processing complete";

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
		// signature 0x04034b50
		const lh = Buffer.alloc(30);
		lh.writeUInt32LE(0x04034b50, 0); // local header sig
		lh.writeUInt16LE(20, 4); // version needed
		lh.writeUInt16LE(0, 6); // flags
		lh.writeUInt16LE(method, 8); // compression
		lh.writeUInt16LE(0, 10); // mod time
		lh.writeUInt16LE(0, 12); // mod date
		lh.writeUInt32LE(0, 14); // crc32 (ignored by our reader)
		lh.writeUInt32LE(comp.length, 18); // compressed size
		lh.writeUInt32LE(raw.length, 22); // uncompressed size
		lh.writeUInt16LE(nameBuf.length, 26); // filename len
		lh.writeUInt16LE(0, 28); // extra len

		const localRecord = Buffer.concat([lh, nameBuf, comp]);
		locals.push(localRecord);

		// Central directory header
		// signature 0x02014b50
		const ch = Buffer.alloc(46);
		ch.writeUInt32LE(0x02014b50, 0); // central header sig
		ch.writeUInt16LE(20, 4); // version made by
		ch.writeUInt16LE(20, 6); // version needed
		ch.writeUInt16LE(0, 8); // flags
		ch.writeUInt16LE(method, 10); // compression
		ch.writeUInt16LE(0, 12); // mod time
		ch.writeUInt16LE(0, 14); // mod date
		ch.writeUInt32LE(0, 16); // crc32
		ch.writeUInt32LE(comp.length, 20); // comp size
		ch.writeUInt32LE(raw.length, 24); // uncomp size
		ch.writeUInt16LE(nameBuf.length, 28); // name len
		ch.writeUInt16LE(0, 30); // extra len
		ch.writeUInt16LE(0, 32); // comment len
		ch.writeUInt16LE(0, 34); // disk start
		ch.writeUInt16LE(0, 36); // internal attrs
		ch.writeUInt32LE(isDir ? 0x10 : 0, 38); // external attrs (dir bit-ish)
		ch.writeUInt32LE(offset, 42); // local header offset

		const centralRecord = Buffer.concat([ch, nameBuf]);
		centrals.push(centralRecord);

		offset += localRecord.length;
	}

	const centralStart = offset;
	const centralData = Buffer.concat(centrals);
	offset += centralData.length;

	// EOCD
	const eocd = Buffer.alloc(22);
	eocd.writeUInt32LE(0x06054b50, 0); // EOCD sig
	eocd.writeUInt16LE(0, 4); // disk #
	eocd.writeUInt16LE(0, 6); // disk start
	eocd.writeUInt16LE(entries.length, 8); // entries on disk
	eocd.writeUInt16LE(entries.length, 10); // total entries
	eocd.writeUInt32LE(centralData.length, 12); // central dir size
	eocd.writeUInt32LE(centralStart, 16); // central dir offset
	eocd.writeUInt16LE(0, 20); // comment len

	return Buffer.concat([...locals, centralData, eocd]);
}

function minimalValidCoursesZip(): Buffer {
	// Must contain "courses/" path prefix. Directory entry is enough.
	return buildZip([{ name: "courses/" }]);
}

describe("POST /api/v1/datasets", () => {
	let datadir: string;
	let app: any;

	beforeEach(async () => {
		datadir = await fs.mkdtemp(path.join(os.tmpdir(), "insightubc-test-"));
		app = await createApp({ datadir });
	});

	afterEach(async () => {
		await fs.rm(datadir, { recursive: true, force: true });
	});

	it("422 when kind is missing and archive is missing", async () => {
		const res = await request(app).post("/api/v1/datasets").expect(422);

		expect(res.body).to.have.property("error", "Validation failed");
		expect(res.body).to.have.property("fields");
		expect(res.body.fields).to.have.property("kind", "expected to be course_offerings");
		expect(res.body.fields).to.have.property("archive", "expected non-empty file");
	});

	it("422 when kind is wrong", async () => {
		const res = await request(app)
			.post("/api/v1/datasets")
			.field("kind", "course_offering") // missing s
			.attach("archive", Buffer.from("not empty"), { filename: "x.zip" })
			.expect(422);

		expect(res.body).to.have.property("error", "Validation failed");
		expect(res.body.fields).to.have.property("kind", "expected to be course_offerings");
	});

	it("422 when archive is missing", async () => {
		const res = await request(app).post("/api/v1/datasets").field("kind", "course_offerings").expect(422);

		expect(res.body).to.have.property("error", "Validation failed");
		expect(res.body.fields).to.have.property("archive", "expected non-empty file");
	});

	it("202 when kind is correct and archive is non-empty", async () => {
		const zip = minimalValidCoursesZip();

		const res = await request(app)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "courses.zip" })
			.expect(202);

		expect(res.body).to.have.property("id");
		expect(res.body).to.have.property("status", "processing");
		expect(res.body).to.have.property("kind", "course_offerings");
		expect(res.body).to.have.property("message", ACCEPTED_MESSAGE);
	});

	it("GET /api/v1/datasets/:id returns a job with correct shape", async () => {
		const zip = minimalValidCoursesZip();

		const postRes = await request(app)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "courses.zip" })
			.expect(202);

		const id = postRes.body.id as string;

		const getRes = await request(app).get(`/api/v1/datasets/${id}`).expect(200);

		expect(getRes.body).to.have.property("id", id);
		expect(getRes.body).to.have.property("kind", "course_offerings");
		expect(getRes.body).to.have.property("stats");
	});

	it("GET returns 404 when id does not exist", async () => {
		const res = await request(app).get("/api/v1/datasets/upload_nonexistent").expect(404);

		expect(res.body).to.deep.equal({
			error: "Not found",
			message: "no dataset with id 'upload_nonexistent'",
		});
	});

	it("GET returns stats object (zeros initially), and message is in spec enum", async () => {
		const zip = minimalValidCoursesZip();

		const postRes = await request(app)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", zip, { filename: "courses.zip" })
			.expect(202);

		const id = postRes.body.id as string;

		const getRes = await request(app).get(`/api/v1/datasets/${id}`).expect(200);

		expect(getRes.body).to.have.property("status");
		expect(getRes.body).to.have.property("message");

		expect([PROCESSING_MESSAGE, COMPLETE_MESSAGE]).to.include(getRes.body.message);

		expect(getRes.body).to.have.property("stats");
		expect(getRes.body.stats).to.deep.include({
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
