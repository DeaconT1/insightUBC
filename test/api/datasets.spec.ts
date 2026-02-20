import { expect } from "chai";
import request from "supertest";
import fs from "fs/promises";
import os from "os";
import path from "path";

import { createApp } from "../../src/App";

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
			.field("kind", "course_offering") // 少了 s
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
		const res = await request(app)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", Buffer.from("dummy zip bytes"), { filename: "courses.zip" })
			.expect(202);

		expect(res.body).to.have.property("id");
		expect(res.body).to.have.property("status", "processing");
		expect(res.body).to.have.property("kind", "course_offerings");
		expect(res.body).to.have.property("message", "Processing in progress");
	});

	it("GET /api/v1/datasets/:id returns the created job", async () => {
		const postRes = await request(app)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", Buffer.from("dummy zip bytes"), { filename: "courses.zip" })
			.expect(202);

		const id = postRes.body.id as string;

		const getRes = await request(app).get(`/api/v1/datasets/${id}`).expect(200);

		expect(getRes.body).to.have.property("id", id);
		expect(getRes.body).to.have.property("status", "processing");
		expect(getRes.body).to.have.property("kind", "course_offerings");
		expect(getRes.body).to.have.property("message", "Processing in progress");
	});

	it("GET returns 404 when id does not exist", async () => {
		const res = await request(app).get("/api/v1/datasets/upload_nonexistent").expect(404);

		expect(res.body).to.deep.equal({
			error: "Not found",
			message: "no dataset with id 'upload_nonexistent'",
		});
	});

	it("GET returns stats object with zero values when still processing", async () => {
		const postRes = await request(app)
			.post("/api/v1/datasets")
			.field("kind", "course_offerings")
			.attach("archive", Buffer.from("dummy zip bytes"), { filename: "courses.zip" })
			.expect(202);

		const id = postRes.body.id as string;

		const getRes = await request(app).get(`/api/v1/datasets/${id}`).expect(200);

		expect(getRes.body).to.have.property("stats");

		expect(getRes.body.stats).to.deep.equal({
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
