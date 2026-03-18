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
			fields: { query: "expected an object" },
		});
	});

	it("422 when query is null", async (): Promise<void> => {
		const res = await request(app).post("/api/v1/search").send({ kind: "course_offerings", query: null }).expect(422);

		expect(res.body.fields.query).to.equal("expected an object");
	});

	it("422 when query is array", async (): Promise<void> => {
		const res = await request(app).post("/api/v1/search").send({ kind: "course_offerings", query: [] }).expect(422);

		expect(res.body.fields.query).to.equal("expected an object");
	});

	it("422 when kind is empty string", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({ kind: "", query: { WHERE: {}, OPTIONS: { COLUMNS: ["dept"] } } })
			.expect(422);

		expect(res.body.fields.kind).to.equal("expected to be course_offerings");
	});

	it("422 when kind is number", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({ kind: 123, query: { WHERE: {}, OPTIONS: { COLUMNS: ["dept"] } } })
			.expect(422);

		expect(res.body.fields.kind).to.equal("expected to be course_offerings");
	});

	it("422 response has only error and fields (no extra top-level keys)", async (): Promise<void> => {
		const res = await request(app).post("/api/v1/search").send({}).expect(422);
		expect(res.body).to.have.keys("error", "fields");
	});

	it("422 on /api/v2/search when kind is invalid for the v2 enum", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v2/search")
			.send({ kind: "sections", query: { WHERE: {}, OPTIONS: { COLUMNS: ["dept"] } } })
			.expect(422);

		expect(res.body).to.deep.equal({
			error: "Validation failed",
			fields: { kind: "expected to be course_offerings or facilities" },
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

	it("400 COLUMNS empty array", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({ kind: "course_offerings", query: { WHERE: {}, OPTIONS: { COLUMNS: [] } } })
			.expect(400);

		expect(res.body.message).to.equal("Missing COLUMNS");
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

	it("200 /api/v2/search accepts facilities queries", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v2/search")
			.send({ kind: "facilities", query: { WHERE: {}, OPTIONS: { COLUMNS: ["name"] } } })
			.expect(200);

		expect(res.body).to.be.an("array");
	});

	it("200 WHERE empty matches all rows", async (): Promise<void> => {
		const offerings: CourseOfferingRow[] = [
			{ dept: "a", code: "1", title: "T", instructor: "I", year: 2024, avg: 80, pass: 1, fail: 0, audit: 0 },
			{ dept: "b", code: "2", title: "T", instructor: "I", year: 2024, avg: 80, pass: 1, fail: 0, audit: 0 },
		];
		const app2 = makeSearchAppWithOfferings(offerings);
		const res = await request(app2)
			.post("/api/v1/search")
			.send({ kind: "course_offerings", query: { WHERE: {}, OPTIONS: { COLUMNS: ["dept"] } } })
			.expect(200);
		expect(res.body).to.have.lengthOf(2);
		expect(res.body.map((r: { dept: string }) => r.dept)).to.have.members(["a", "b"]);
	});

	it("200 result rows contain only COLUMNS keys (no extra keys)", async (): Promise<void> => {
		const offerings: CourseOfferingRow[] = [
			{ dept: "math", code: "101", title: "T", instructor: "I", year: 2024, avg: 90, pass: 1, fail: 0, audit: 0 },
		];
		const app2 = makeSearchAppWithOfferings(offerings);
		const res = await request(app2)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: { WHERE: {}, OPTIONS: { COLUMNS: ["dept", "code"] } },
			})
			.expect(200);
		expect(res.body).to.have.lengthOf(1);
		expect(res.body[0]).to.have.keys("dept", "code");
		expect(res.body[0]).to.deep.equal({ dept: "math", code: "101" });
	});

	it("200 IS exact match (no wildcard)", async (): Promise<void> => {
		const offerings: CourseOfferingRow[] = [
			{ dept: "math", code: "1", title: "T", instructor: "I", year: 2024, avg: 80, pass: 1, fail: 0, audit: 0 },
			{ dept: "cpsc", code: "2", title: "T", instructor: "I", year: 2024, avg: 80, pass: 1, fail: 0, audit: 0 },
		];
		const app2 = makeSearchAppWithOfferings(offerings);
		const res = await request(app2)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: {
					WHERE: { IS: { dept: "math" } },
					OPTIONS: { COLUMNS: ["dept", "code"] },
				},
			})
			.expect(200);
		expect(res.body).to.deep.equal([{ dept: "math", code: "1" }]);
	});

	it("200 single column returns one key per row", async (): Promise<void> => {
		const offerings: CourseOfferingRow[] = [
			{ dept: "x", code: "1", title: "T", instructor: "I", year: 2024, avg: 80, pass: 1, fail: 0, audit: 0 },
		];
		const app2 = makeSearchAppWithOfferings(offerings);
		const res = await request(app2)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: { WHERE: {}, OPTIONS: { COLUMNS: ["title"] } },
			})
			.expect(200);
		expect(res.body[0]).to.have.keys("title");
		expect(res.body[0].title).to.equal("T");
	});

	it("200 all valid columns in COLUMNS", async (): Promise<void> => {
		const offerings: CourseOfferingRow[] = [
			{
				dept: "d",
				code: "c",
				title: "Title",
				instructor: "Inst",
				year: 2023,
				avg: 85.5,
				pass: 10,
				fail: 1,
				audit: 0,
			},
		];
		const app2 = makeSearchAppWithOfferings(offerings);
		const cols = ["dept", "code", "title", "instructor", "year", "avg", "pass", "fail", "audit"];
		const res = await request(app2)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: { WHERE: {}, OPTIONS: { COLUMNS: cols } },
			})
			.expect(200);
		expect(res.body[0]).to.have.keys(cols);
		expect(res.body[0]).to.deep.include({
			dept: "d",
			code: "c",
			title: "Title",
			instructor: "Inst",
			year: 2023,
			avg: 85.5,
			pass: 10,
			fail: 1,
			audit: 0,
		});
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

	it("200 supports LT filter", async (): Promise<void> => {
		const offerings: CourseOfferingRow[] = [
			{ dept: "a", code: "1", title: "T", instructor: "I", year: 2024, avg: 80, pass: 1, fail: 0, audit: 0 },
			{ dept: "b", code: "2", title: "T", instructor: "I", year: 2024, avg: 90, pass: 1, fail: 0, audit: 0 },
			{ dept: "c", code: "3", title: "T", instructor: "I", year: 2024, avg: 100, pass: 1, fail: 0, audit: 0 },
		];
		const app2 = makeSearchAppWithOfferings(offerings);

		const res = await request(app2)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: {
					WHERE: { LT: { avg: 95 } },
					OPTIONS: { COLUMNS: ["dept", "avg"] },
				},
			})
			.expect(200);

		expect(res.body).to.have.lengthOf(2);
		expect(res.body.map((r: { dept: string }) => r.dept)).to.have.members(["a", "b"]);
	});

	it("200 supports EQ filter", async (): Promise<void> => {
		const offerings: CourseOfferingRow[] = [
			{ dept: "a", code: "1", title: "T", instructor: "I", year: 2020, avg: 85, pass: 1, fail: 0, audit: 0 },
			{ dept: "b", code: "2", title: "T", instructor: "I", year: 2024, avg: 85, pass: 1, fail: 0, audit: 0 },
			{ dept: "c", code: "3", title: "T", instructor: "I", year: 2024, avg: 90, pass: 1, fail: 0, audit: 0 },
		];
		const app2 = makeSearchAppWithOfferings(offerings);

		const res = await request(app2)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: {
					WHERE: { EQ: { year: 2024 } },
					OPTIONS: { COLUMNS: ["dept", "year"] },
				},
			})
			.expect(200);

		expect(res.body).to.have.lengthOf(2);
		expect(res.body.map((r: { dept: string }) => r.dept)).to.have.members(["b", "c"]);
	});

	it("200 supports IS wildcard (suffix)", async (): Promise<void> => {
		const offerings: CourseOfferingRow[] = [
			{ dept: "math", code: "1", title: "Algebra", instructor: "I", year: 2024, avg: 80, pass: 1, fail: 0, audit: 0 },
			{ dept: "cpsc", code: "2", title: "Calculus", instructor: "I", year: 2024, avg: 80, pass: 1, fail: 0, audit: 0 },
		];
		const app2 = makeSearchAppWithOfferings(offerings);

		const res = await request(app2)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: {
					WHERE: { IS: { title: "*bra" } },
					OPTIONS: { COLUMNS: ["title", "dept"] },
				},
			})
			.expect(200);

		expect(res.body).to.deep.equal([{ title: "Algebra", dept: "math" }]);
	});

	it("200 supports IS wildcard (contains)", async (): Promise<void> => {
		const offerings: CourseOfferingRow[] = [
			{
				dept: "math",
				code: "1",
				title: "Intro to Algebra",
				instructor: "I",
				year: 2024,
				avg: 80,
				pass: 1,
				fail: 0,
				audit: 0,
			},
			{ dept: "cpsc", code: "2", title: "Calculus", instructor: "I", year: 2024, avg: 80, pass: 1, fail: 0, audit: 0 },
		];
		const app2 = makeSearchAppWithOfferings(offerings);

		const res = await request(app2)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: {
					WHERE: { IS: { title: "*Algebra*" } },
					OPTIONS: { COLUMNS: ["title"] },
				},
			})
			.expect(200);

		expect(res.body).to.deep.equal([{ title: "Intro to Algebra" }]);
	});

	it("200 supports AND filter", async (): Promise<void> => {
		const offerings: CourseOfferingRow[] = [
			{ dept: "math", code: "1", title: "T", instructor: "A", year: 2024, avg: 90, pass: 1, fail: 0, audit: 0 },
			{ dept: "math", code: "2", title: "T", instructor: "B", year: 2023, avg: 90, pass: 1, fail: 0, audit: 0 },
			{ dept: "cpsc", code: "3", title: "T", instructor: "A", year: 2024, avg: 90, pass: 1, fail: 0, audit: 0 },
		];
		const app2 = makeSearchAppWithOfferings(offerings);

		const res = await request(app2)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: {
					WHERE: { AND: [{ IS: { dept: "math" } }, { EQ: { year: 2024 } }] },
					OPTIONS: { COLUMNS: ["dept", "code", "year"] },
				},
			})
			.expect(200);

		expect(res.body).to.deep.equal([{ dept: "math", code: "1", year: 2024 }]);
	});

	it("200 supports OR filter", async (): Promise<void> => {
		const offerings: CourseOfferingRow[] = [
			{ dept: "math", code: "1", title: "T", instructor: "I", year: 2024, avg: 80, pass: 1, fail: 0, audit: 0 },
			{ dept: "cpsc", code: "2", title: "T", instructor: "I", year: 2023, avg: 90, pass: 1, fail: 0, audit: 0 },
		];
		const app2 = makeSearchAppWithOfferings(offerings);

		const res = await request(app2)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: {
					WHERE: { OR: [{ IS: { dept: "math" } }, { GT: { avg: 85 } }] },
					OPTIONS: { COLUMNS: ["dept", "avg"] },
				},
			})
			.expect(200);

		expect(res.body).to.have.lengthOf(2);
	});

	it("200 supports NOT filter", async (): Promise<void> => {
		const offerings: CourseOfferingRow[] = [
			{ dept: "math", code: "1", title: "T", instructor: "I", year: 2024, avg: 80, pass: 1, fail: 0, audit: 0 },
			{ dept: "cpsc", code: "2", title: "T", instructor: "I", year: 2024, avg: 80, pass: 1, fail: 0, audit: 0 },
		];
		const app2 = makeSearchAppWithOfferings(offerings);

		const res = await request(app2)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: {
					WHERE: { NOT: { IS: { dept: "math" } } },
					OPTIONS: { COLUMNS: ["dept"] },
				},
			})
			.expect(200);

		expect(res.body).to.deep.equal([{ dept: "cpsc" }]);
	});

	it("200 ORDER by string column", async (): Promise<void> => {
		const offerings: CourseOfferingRow[] = [
			{ dept: "zzz", code: "1", title: "T", instructor: "I", year: 2024, avg: 80, pass: 1, fail: 0, audit: 0 },
			{ dept: "aaa", code: "2", title: "T", instructor: "I", year: 2024, avg: 80, pass: 1, fail: 0, audit: 0 },
			{ dept: "mmm", code: "3", title: "T", instructor: "I", year: 2024, avg: 80, pass: 1, fail: 0, audit: 0 },
		];
		const app2 = makeSearchAppWithOfferings(offerings);

		const res = await request(app2)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: {
					WHERE: {},
					OPTIONS: { COLUMNS: ["dept"], ORDER: "dept" },
				},
			})
			.expect(200);

		expect(res.body).to.deep.equal([{ dept: "aaa" }, { dept: "mmm" }, { dept: "zzz" }]);
	});

	it("200 without ORDER returns array in unspecified order", async (): Promise<void> => {
		const offerings: CourseOfferingRow[] = [
			{ dept: "a", code: "1", title: "T", instructor: "I", year: 2024, avg: 80, pass: 1, fail: 0, audit: 0 },
		];
		const app2 = makeSearchAppWithOfferings(offerings);

		const res = await request(app2)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: { WHERE: {}, OPTIONS: { COLUMNS: ["dept"] } },
			})
			.expect(200);

		expect(res.body).to.be.an("array");
		expect(res.body).to.have.lengthOf(1);
		expect(res.body[0]).to.deep.equal({ dept: "a" });
	});

	it("400 EQ must be an object with one mfield of type number", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: { WHERE: { EQ: { avg: "not a number" } }, OPTIONS: { COLUMNS: ["dept"] } },
			})
			.expect(400);

		expect(res.body).to.deep.equal({
			error: "Invalid query",
			message: "EQ must be an object with one mfield of type number",
		});
	});

	it("400 GT must be an object with one mfield of type number", async (): Promise<void> => {
		const res = await request(app)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: { WHERE: { GT: { year: "2024" } }, OPTIONS: { COLUMNS: ["dept"] } },
			})
			.expect(400);

		expect(res.body).to.deep.equal({
			error: "Invalid query",
			message: "GT must be an object with one mfield of type number",
		});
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

	it("413 response has only error, message, limit (no extra keys)", async (): Promise<void> => {
		const big: CourseOfferingRow[] = Array.from({ length: TOO_MANY_RESULTS_LIMIT_PLUS_ONE }, (_v, i) => ({
			dept: "x",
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
			.send({ kind: "course_offerings", query: { WHERE: {}, OPTIONS: { COLUMNS: ["dept"] } } })
			.expect(413);
		expect(res.body).to.have.keys("error", "message", "limit");
	});
});
