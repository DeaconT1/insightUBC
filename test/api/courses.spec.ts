import { expect } from "chai";
import request from "supertest";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import { StatusCodes } from "http-status-codes";

import { createApp } from "../../src/App";

describe("Courses API", () => {
	let app: any;

	beforeEach(async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "cpsc310-courses-"));
		app = await createApp({ datadir: dir });
	});

	// =========================
	// GET /courses
	// =========================
	describe("GET /api/v1/courses", () => {
		it("200 returns empty list initially", async () => {
			const res = await request(app).get("/api/v1/courses").expect(StatusCodes.OK);

			expect(res.body.total).to.equal(0);
			expect(res.body.items).to.deep.equal([]);
		});

		it("200 supports pagination", async () => {
			await request(app).put("/api/v1/courses/a").send({ title: "A", dept: "d", code: "1" });
			await request(app).put("/api/v1/courses/b").send({ title: "B", dept: "d", code: "2" });
			await request(app).put("/api/v1/courses/c").send({ title: "C", dept: "d", code: "3" });

			const res = await request(app).get("/api/v1/courses?limit=2&offset=1").expect(StatusCodes.OK);

			expect(res.body.total).to.equal(3);
			expect(res.body.limit).to.equal(2);
			expect(res.body.offset).to.equal(1);
			expect(res.body.items).to.have.lengthOf(2);
		});

		it("400 invalid pagination parameters", async () => {
			await request(app).get("/api/v1/courses?limit=-1").expect(StatusCodes.BAD_REQUEST);
		});
	});

	// =========================
	// GET /courses/:id
	// =========================
	describe("GET /api/v1/courses/:id", () => {
		it("404 when course does not exist", async () => {
			await request(app).get("/api/v1/courses/not-exist").expect(StatusCodes.NOT_FOUND);
		});

		it("200 returns existing course", async () => {
			await request(app)
				.put("/api/v1/courses/c1")
				.send({ title: "Intro", dept: "cpsc", code: "310" })
				.expect(StatusCodes.CREATED);

			const res = await request(app).get("/api/v1/courses/c1").expect(StatusCodes.OK);

			expect(res.body.id).to.equal("c1");
			expect(res.body.title).to.equal("Intro");
			expect(res.body.dept).to.equal("cpsc");
			expect(res.body.code).to.equal("310");
		});
	});

	// =========================
	// PUT /courses/:id
	// =========================
	describe("PUT /api/v1/courses/:id", () => {
		it("201 when creating new course", async () => {
			const res = await request(app)
				.put("/api/v1/courses/new")
				.send({ title: "T", dept: "d", code: "1" })
				.expect(StatusCodes.CREATED);

			expect(res.body.id).to.equal("new");
		});

		it("204 when updating existing course", async () => {
			await request(app)
				.put("/api/v1/courses/c1")
				.send({ title: "A", dept: "d", code: "1" })
				.expect(StatusCodes.CREATED);

			await request(app)
				.put("/api/v1/courses/c1")
				.send({ title: "B", dept: "d2", code: "2" })
				.expect(StatusCodes.NO_CONTENT);
		});

		it("422 invalid body", async () => {
			await request(app).put("/api/v1/courses/c1").send({ wrong: "field" }).expect(StatusCodes.UNPROCESSABLE_ENTITY);
		});
	});

	// =========================
	// DELETE /courses/:id
	// =========================
	describe("DELETE /api/v1/courses/:id", () => {
		it("404 when deleting non-existent course", async () => {
			await request(app).delete("/api/v1/courses/nope").expect(StatusCodes.NOT_FOUND);
		});

		it("200 when deleting existing course", async () => {
			await request(app)
				.put("/api/v1/courses/c1")
				.send({ title: "T", dept: "d", code: "1" })
				.expect(StatusCodes.CREATED);

			const res = await request(app).delete("/api/v1/courses/c1").expect(StatusCodes.OK);

			expect(res.body.id).to.equal("c1");
			expect(res.body).to.have.property("deletedSections");
		});
	});
});
