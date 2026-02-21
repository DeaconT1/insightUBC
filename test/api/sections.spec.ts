import { expect } from "chai";
import request from "supertest";
import fs from "fs/promises";
import os from "os";
import path from "path";

import { createApp } from "../../src/App";

describe("Sections API", () => {
	let datadir: string;
	let app: any;

	beforeEach(async () => {
		datadir = await fs.mkdtemp(path.join(os.tmpdir(), "sections-test-"));
		app = await createApp({ datadir });

		// 先创建一个 course，所有 section 测试都依赖它
		await request(app)
			.put("/api/v1/courses/cpsc310")
			.send({
				title: "Software Engineering",
				dept: "CPSC",
				code: "310",
			})
			.expect(201);
	});

	afterEach(async () => {
		await fs.rm(datadir, { recursive: true, force: true });
	});

	const validPayload = {
		instructor: "Gregor",
		year: 2023,
		avg: 85,
		pass: 100,
		fail: 5,
		audit: 2,
	};

	// =========================
	// PUT
	// =========================

	it("PUT creates section (201)", async () => {
		const res = await request(app).put("/api/v1/courses/cpsc310/sections/001").send(validPayload).expect(201);

		expect(res.body).to.include({
			id: "001",
			instructor: "Gregor",
			year: 2023,
			avg: 85,
			pass: 100,
			fail: 5,
			audit: 2,
		});

		expect(res.body.links).to.have.property("self", "/api/v1/courses/cpsc310/sections/001");
	});

	it("PUT updates existing section (204)", async () => {
		await request(app).put("/api/v1/courses/cpsc310/sections/001").send(validPayload).expect(201);

		await request(app).put("/api/v1/courses/cpsc310/sections/001").send(validPayload).expect(204);
	});

	it("PUT returns 422 for invalid payload", async () => {
		const res = await request(app).put("/api/v1/courses/cpsc310/sections/001").send({ instructor: 123 }).expect(422);

		expect(res.body).to.have.property("error", "Validation failed");
		expect(res.body).to.have.property("fields");
	});

	it("PUT returns 422 for non-object body", async () => {
		await request(app).put("/api/v1/courses/cpsc310/sections/001").send("not object").expect(422);
	});

	it("PUT returns 404 if course not found", async () => {
		await request(app).put("/api/v1/courses/unknown/sections/001").send(validPayload).expect(404);
	});

	// =========================
	// GET LIST
	// =========================

	it("GET list returns sections", async () => {
		await request(app).put("/api/v1/courses/cpsc310/sections/001").send(validPayload).expect(201);

		const res = await request(app).get("/api/v1/courses/cpsc310/sections").expect(200);

		expect(res.body.items).to.have.length(1);
		expect(res.body.total).to.equal(1);
	});

	it("GET list supports pagination", async () => {
		await request(app).put("/api/v1/courses/cpsc310/sections/001").send(validPayload).expect(201);
		await request(app)
			.put("/api/v1/courses/cpsc310/sections/002")
			.send({ ...validPayload, instructor: "Other" })
			.expect(201);
		await request(app)
			.put("/api/v1/courses/cpsc310/sections/003")
			.send({ ...validPayload, instructor: "Third" })
			.expect(201);

		const res = await request(app).get("/api/v1/courses/cpsc310/sections?limit=2&offset=1").expect(200);

		expect(res.body.total).to.equal(3);
		expect(res.body.limit).to.equal(2);
		expect(res.body.offset).to.equal(1);
		expect(res.body.items).to.have.lengthOf(2);
	});

	it("GET list returns 400 for invalid pagination", async () => {
		const res = await request(app).get("/api/v1/courses/cpsc310/sections?limit=-1").expect(400);

		expect(res.body).to.have.property("error", "Invalid request parameters");
		expect(res.body).to.have.property("params");
	});

	it("GET list returns 404 if course not found", async () => {
		await request(app).get("/api/v1/courses/unknown/sections").expect(404);
	});

	// =========================
	// GET SINGLE
	// =========================

	it("GET single section works", async () => {
		await request(app).put("/api/v1/courses/cpsc310/sections/001").send(validPayload).expect(201);

		const res = await request(app).get("/api/v1/courses/cpsc310/sections/001").expect(200);

		expect(res.body.id).to.equal("001");
		expect(res.body.instructor).to.equal("Gregor");
	});

	it("GET single returns 404 if section not found", async () => {
		await request(app).get("/api/v1/courses/cpsc310/sections/999").expect(404);
	});

	// =========================
	// DELETE
	// =========================

	it("DELETE removes section and returns full metadata", async () => {
		await request(app).put("/api/v1/courses/cpsc310/sections/001").send(validPayload).expect(201);

		const res = await request(app).delete("/api/v1/courses/cpsc310/sections/001").expect(200);

		expect(res.body).to.include({
			id: "001",
			instructor: "Gregor",
			year: 2023,
			avg: 85,
			pass: 100,
			fail: 5,
			audit: 2,
		});
	});

	it("DELETE returns 404 if section not found", async () => {
		await request(app).delete("/api/v1/courses/cpsc310/sections/999").expect(404);
	});

	it("DELETE then GET returns 404", async () => {
		await request(app).put("/api/v1/courses/cpsc310/sections/001").send(validPayload).expect(201);

		await request(app).delete("/api/v1/courses/cpsc310/sections/001").expect(200);

		await request(app).get("/api/v1/courses/cpsc310/sections/001").expect(404);
	});
});
