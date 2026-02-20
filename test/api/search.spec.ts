import { expect } from "chai";
import request from "supertest";
import fs from "fs/promises";
import os from "os";
import path from "path";
import express, { type Express, type Request, type Response, type NextFunction } from "express";

import { createApp } from "../../src/App";
import { searchRouter } from "../../src/routes/search";
import { SearchService, type CourseOfferingRow } from "../../src/services/SearchService";
import { HttpError } from "../../src/util/errors";

const TOO_MANY_RESULTS_LIMIT = 5000;
const TOO_MANY_RESULTS_LIMIT_PLUS_ONE = TOO_MANY_RESULTS_LIMIT + 1;

/**
 * 构造一个只挂载 /api/v1/search 的 app，SearchService 使用自定义 offerings 数据源。
 * 用来测 200(真实结果) / 413(>5000)。
 */
function makeSearchAppWithOfferings(offerings: CourseOfferingRow[]): Express {
	const app = express();
	app.use(express.json());

	const service = new SearchService(() => offerings);
	app.use("/api/v1/search", searchRouter(service));

	// 与 App.ts 一样的 error middleware（确保 400/413 body 返回一致）
	app.use((err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
		if (err instanceof HttpError) {
			res.status(err.status).json(err.body);
			return;
		}
		res.status(500).json({ error: "Internal server error" });
	});

	return app;
}

describe("POST /api/v1/search", () => {
	let datadir: string;
	let app: Express;

	beforeEach(async (): Promise<void> => {
		datadir = await fs.mkdtemp(path.join(os.tmpdir(), "insightubc-search-test-"));
		app = await createApp({ datadir });
	});

	afterEach(async (): Promise<void> => {
		await fs.rm(datadir, { recursive: true, force: true });
	});

	// -------------------------
	// 422: request body 校验
	// -------------------------
	it("422 when kind missing and query missing", async (): Promise<void> => {
		const res = await request(app).post("/api/v1/search").send({}).expect(422);

		expect(res.body).to.deep.equal({
			error: "Validation failed",
			fields: {
				kind: "required but missing",
				query: "required but missing",
			},
		});
	});

	it("422 when kind is wrong", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({
				kind: "course_offering",
				query: { WHERE: {}, OPTIONS: { COLUMNS: ["dept"] } },
			})
			.expect(422);

		expect(res.body).to.deep.equal({
			error: "Validation failed",
			fields: { kind: "expected to be course_offerings" },
		});
	});

	it("422 when query is not an object", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({ kind: "course_offerings", query: "not-an-object" })
			.expect(422);

		expect(res.body).to.deep.equal({
			error: "Validation failed",
			fields: { query: "required but missing" },
		});
	});

	// -------------------------
	// 400: DSL / EBNF 校验
	// -------------------------
	it("400 Missing WHERE", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({ kind: "course_offerings", query: { OPTIONS: { COLUMNS: ["dept"] } } })
			.expect(400);

		expect(res.body).to.deep.equal({ error: "Invalid query", message: "Missing WHERE" });
	});

	it("400 Missing OPTIONS", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({ kind: "course_offerings", query: { WHERE: {} } })
			.expect(400);

		expect(res.body).to.deep.equal({ error: "Invalid query", message: "Missing OPTIONS" });
	});

	it("400 Missing COLUMNS", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({ kind: "course_offerings", query: { WHERE: {}, OPTIONS: {} } })
			.expect(400);

		expect(res.body).to.deep.equal({ error: "Invalid query", message: "Missing COLUMNS" });
	});

	it("400 Unknown key in COLUMNS", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({ kind: "course_offerings", query: { WHERE: {}, OPTIONS: { COLUMNS: ["badkey"] } } })
			.expect(400);

		expect(res.body).to.deep.equal({ error: "Invalid query", message: "Unknown key in COLUMNS" });
	});

	it("400 ORDER must be a key in COLUMNS", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: { WHERE: {}, OPTIONS: { COLUMNS: ["dept"], ORDER: "avg" } },
			})
			.expect(400);

		expect(res.body).to.deep.equal({ error: "Invalid query", message: "ORDER must be a key in COLUMNS" });
	});

	it("400 WHERE must be an object with at most one FILTER (too many filters)", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: { WHERE: { GT: { avg: 90 }, LT: { avg: 100 } }, OPTIONS: { COLUMNS: ["dept"] } },
			})
			.expect(400);

		expect(res.body).to.deep.equal({
			error: "Invalid query",
			message: "WHERE must be an object with at most one FILTER",
		});
	});

	it("400 OPTIONS must be an object with COLUMNS and optional ORDER (extra key)", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: { WHERE: {}, OPTIONS: { COLUMNS: ["dept"], FOO: 1 } },
			})
			.expect(400);

		expect(res.body).to.deep.equal({
			error: "Invalid query",
			message: "OPTIONS must be an object with COLUMNS and optional ORDER",
		});
	});

	it("400 AND must be a non-empty array of FILTER objects", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: { WHERE: { AND: [] }, OPTIONS: { COLUMNS: ["dept"] } },
			})
			.expect(400);

		expect(res.body).to.deep.equal({
			error: "Invalid query",
			message: "AND must be a non-empty array of FILTER objects",
		});
	});

	it("400 OR must be a non-empty array of FILTER objects", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: { WHERE: { OR: [] }, OPTIONS: { COLUMNS: ["dept"] } },
			})
			.expect(400);

		expect(res.body).to.deep.equal({
			error: "Invalid query",
			message: "OR must be a non-empty array of FILTER objects",
		});
	});

	it("400 NOT must be a FILTER object", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: { WHERE: { NOT: 123 }, OPTIONS: { COLUMNS: ["dept"] } },
			})
			.expect(400);

		expect(res.body).to.deep.equal({
			error: "Invalid query",
			message: "NOT must be a FILTER object",
		});
	});

	it("400 LT must be an object with one mfield of type number", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: { WHERE: { LT: { avg: "nope" } }, OPTIONS: { COLUMNS: ["dept"] } },
			})
			.expect(400);

		expect(res.body).to.deep.equal({
			error: "Invalid query",
			message: "LT must be an object with one mfield of type number",
		});
	});

	it("400 IS must be an object with one sfield of type string", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: { WHERE: { IS: { dept: 123 } }, OPTIONS: { COLUMNS: ["dept"] } },
			})
			.expect(400);

		expect(res.body).to.deep.equal({
			error: "Invalid query",
			message: "IS must be an object with one sfield of type string",
		});
	});

	it("400 IS asterisks can only be first or last character", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: { WHERE: { IS: { dept: "m*th" } }, OPTIONS: { COLUMNS: ["dept"] } },
			})
			.expect(400);

		expect(res.body).to.deep.equal({
			error: "Invalid query",
			message: "IS asterisks can only be first or last character",
		});
	});

	// -------------------------
	// 200: 空数据也能返回数组（基础正确性）
	// -------------------------
	it("200 returns an array (possibly empty) for a valid query", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({ kind: "course_offerings", query: { WHERE: {}, OPTIONS: { COLUMNS: ["dept"] } } })
			.expect(200);

		expect(res.body).to.be.an("array");
	});

	// -------------------------
	// 200: 有数据 + 过滤/投影/排序（用临时 app）
	// -------------------------
	it("200 filters with GT, projects COLUMNS, and sorts with ORDER", async (): Promise<void> => {
		const offerings: CourseOfferingRow[] = [
			{ dept: "cnps", code: "110", title: "X", instructor: "A", year: 2024, avg: 99.19, pass: 1, fail: 0, audit: 0 },
			{ dept: "math", code: "101", title: "Y", instructor: "B", year: 2024, avg: 99.5, pass: 1, fail: 0, audit: 0 },
			{ dept: "math", code: "200", title: "Z", instructor: "C", year: 2024, avg: 99.78, pass: 1, fail: 0, audit: 0 },
		];
		const app2 = makeSearchAppWithOfferings(offerings);

		const res = await request(app2)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: {
					WHERE: { GT: { avg: 99 } },
					OPTIONS: { COLUMNS: ["dept", "avg"], ORDER: "avg" },
				},
			})
			.expect(200);

		expect(res.body).to.deep.equal([
			{ dept: "cnps", avg: 99.19 },
			{ dept: "math", avg: 99.5 },
			{ dept: "math", avg: 99.78 },
		]);
	});

	it("200 supports IS wildcard (prefix)", async (): Promise<void> => {
		const offerings: CourseOfferingRow[] = [
			{ dept: "cnps", code: "110", title: "X", instructor: "A", year: 2024, avg: 90, pass: 1, fail: 0, audit: 0 },
			{ dept: "math", code: "101", title: "Y", instructor: "B", year: 2024, avg: 91, pass: 1, fail: 0, audit: 0 },
		];
		const app2 = makeSearchAppWithOfferings(offerings);

		const res = await request(app2)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: {
					WHERE: { IS: { dept: "m*" } },
					OPTIONS: { COLUMNS: ["dept", "code"] },
				},
			})
			.expect(200);

		expect(res.body).to.deep.equal([{ dept: "math", code: "101" }]);
	});

	// -------------------------
	// 413: > 5000 results（用临时 app）
	// -------------------------
	it("413 when query would return more than 5000 results", async (): Promise<void> => {
		const big: CourseOfferingRow[] = Array.from({ length: TOO_MANY_RESULTS_LIMIT_PLUS_ONE }, (_v, i) => ({
			dept: "math",
			code: String(i),
			title: "T",
			instructor: "I",
			year: 2024,
			avg: 80,
			pass: 1,
			fail: 0,
			audit: 0,
		}));

		const app2 = makeSearchAppWithOfferings(big);

		const res = await request(app2)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: { WHERE: {}, OPTIONS: { COLUMNS: ["dept"] } },
			})
			.expect(413);

		expect(res.body).to.deep.equal({
			error: "Too many results",
			message: "Query would return more than 5000 results",
			limit: TOO_MANY_RESULTS_LIMIT,
		});
	});
});
