import express, { type Express, type Request, type Response, type NextFunction } from "express";
import { expect } from "chai";
import request from "supertest";

import { coursesRouter } from "../../src/routes/courses";
import { HttpError } from "../../src/util/errors";

import type { CourseService, Course, CoursePayload } from "../../src/services/CourseService";
/**
 * Make an express app mounting only /api/v1/courses with a consistent error handler.
 */
function makeApp(courseService: CourseService): Express {
	const app = express();
	app.use(express.json());

	app.use("/api/v1/courses", coursesRouter(courseService));

	app.use((err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
		if (err instanceof HttpError) {
			res.status(err.status).json(err.body);
			return;
		}
		res.status(500).json({ error: "Internal Server Error" });
	});

	return app;
}

function courseDTO(c: Course): {
	id: string;
	title: string;
	dept: string;
	code: string;
	links: { self: string; sections: string };
} {
	return {
		id: c.id,
		title: c.title,
		dept: c.dept,
		code: c.code,
		links: {
			self: `/api/v1/courses/${c.id}`,
			sections: `/api/v1/courses/${c.id}/sections`,
		},
	};
}

/**
 * Spy/Fake service implementing the full CourseService contract used by the router.
 * We record calls so we can assert parsing + id passthrough.
 */
class SpyCourseService implements CourseService {
	public listCalls: Array<{ limit: number; offset: number }> = [];
	public getCalls: string[] = [];
	public upsertCalls: Array<{ id: string; payload: CoursePayload }> = [];
	public deleteCalls: string[] = [];

	private readonly listResp: { items: Course[]; total: number };
	private readonly getMap: Map<string, Course>;
	private readonly upsertRespMap: Map<string, { created: boolean; course: Course }>;
	private readonly deleteMap: Map<string, { id: string; deletedSections: number } | null>;

	constructor(opts?: {
		listResp?: { items: Course[]; total: number };
		getCourses?: Course[];
		upsertRespById?: Array<{ id: string; created: boolean; course: Course }>;
		deleteRespById?: Array<{ id: string; resp: { id: string; deletedSections: number } | null }>;
	}) {
		this.listResp = opts?.listResp ?? { items: [], total: 0 };
		this.getMap = new Map((opts?.getCourses ?? []).map((c) => [c.id, c]));

		this.upsertRespMap = new Map(
			(opts?.upsertRespById ?? []).map((x) => [x.id, { created: x.created, course: x.course }])
		);

		this.deleteMap = new Map((opts?.deleteRespById ?? []).map((x) => [x.id, x.resp]));
	}

	public async listCourses(limit: number, offset: number): Promise<{ items: Course[]; total: number }> {
		this.listCalls.push({ limit, offset });
		return this.listResp;
	}

	public async getCourse(id: string): Promise<Course | null> {
		this.getCalls.push(id);
		return this.getMap.get(id) ?? null;
	}

	public async upsertCourse(id: string, payload: CoursePayload): Promise<{ created: boolean; course: Course }> {
		this.upsertCalls.push({ id, payload });

		// If caller configured a response for this id, use it.
		const configured = this.upsertRespMap.get(id);
		if (configured) return configured;

		// Default: "created" and echo payload into course (minimal deterministic behavior).
		return {
			created: true,
			course: { id, ...payload } as Course,
		};
	}

	public async deleteCourse(id: string): Promise<{ id: string; deletedSections: number } | null> {
		this.deleteCalls.push(id);

		if (this.deleteMap.has(id)) return this.deleteMap.get(id)!;
		return { id, deletedSections: 0 };
	}
}

describe("Courses API", () => {
	describe("GET /api/v1/courses", () => {
		describe("200 OK behavior", () => {
			it("returns default pagination when no query params", async () => {
				const svc = new SpyCourseService({ listResp: { items: [], total: 0 } });
				const app = makeApp(svc);

				const res = await request(app).get("/api/v1/courses").expect(200);

				expect(res.body).to.deep.equal({
					items: [],
					total: 0,
					limit: 100,
					offset: 0,
				});
				expect(svc.listCalls).to.deep.equal([{ limit: 100, offset: 0 }]);
			});

			it("accepts valid limit/offset and echoes them back", async () => {
				const svc = new SpyCourseService({ listResp: { items: [], total: 0 } });
				const app = makeApp(svc);

				const res = await request(app).get("/api/v1/courses").query({ limit: "1", offset: "0" }).expect(200);

				expect(res.body).to.deep.equal({
					items: [],
					total: 0,
					limit: 1,
					offset: 0,
				});
				expect(svc.listCalls).to.deep.equal([{ limit: 1, offset: 0 }]);
			});

			it("accepts boundary values: limit=5000, offset=0", async () => {
				const svc = new SpyCourseService({ listResp: { items: [], total: 0 } });
				const app = makeApp(svc);

				const res = await request(app).get("/api/v1/courses").query({ limit: "5000", offset: "0" }).expect(200);

				expect(res.body).to.deep.equal({
					items: [],
					total: 0,
					limit: 5000,
					offset: 0,
				});
				expect(svc.listCalls).to.deep.equal([{ limit: 5000, offset: 0 }]);
			});

			it("accepts offset > 0", async () => {
				const svc = new SpyCourseService({ listResp: { items: [], total: 0 } });
				const app = makeApp(svc);

				const res = await request(app).get("/api/v1/courses").query({ offset: "123" }).expect(200);

				expect(res.body).to.deep.equal({
					items: [],
					total: 0,
					limit: 100,
					offset: 123,
				});
				expect(svc.listCalls).to.deep.equal([{ limit: 100, offset: 123 }]);
			});

			it("returns service-provided items/total and maps to DTO with links", async () => {
				const items: Course[] = [
					{ id: "A", title: "TA", dept: "CPSC", code: "310" },
					{ id: "B", title: "TB", dept: "MATH", code: "101" },
				];
				const svc = new SpyCourseService({ listResp: { items, total: 999 } });
				const app = makeApp(svc);

				const res = await request(app).get("/api/v1/courses").query({ limit: "2", offset: "0" }).expect(200);

				expect(res.body).to.deep.equal({
					items: [courseDTO(items[0]), courseDTO(items[1])],
					total: 999,
					limit: 2,
					offset: 0,
				});
			});
		});

		describe("400 Invalid request parameters (pagination)", () => {
			it("limit=0 is invalid", async () => {
				const app = makeApp(new SpyCourseService());
				const res = await request(app).get("/api/v1/courses").query({ limit: "0" }).expect(400);

				expect(res.body).to.deep.equal({
					error: "Invalid request parameters",
					params: { limit: "expected an integer between 1 and 5000" },
				});
			});

			it("limit=5001 is invalid", async () => {
				const app = makeApp(new SpyCourseService());
				const res = await request(app).get("/api/v1/courses").query({ limit: "5001" }).expect(400);

				expect(res.body).to.deep.equal({
					error: "Invalid request parameters",
					params: { limit: "expected an integer between 1 and 5000" },
				});
			});

			it("offset=-1 is invalid", async () => {
				const app = makeApp(new SpyCourseService());
				const res = await request(app).get("/api/v1/courses").query({ offset: "-1" }).expect(400);

				expect(res.body).to.deep.equal({
					error: "Invalid request parameters",
					params: { offset: "expected an integer >= 0" },
				});
			});

			it("multiple invalid params at once returns both errors", async () => {
				const app = makeApp(new SpyCourseService());
				const res = await request(app).get("/api/v1/courses").query({ limit: "0", offset: "-1" }).expect(400);

				expect(res.body).to.deep.equal({
					error: "Invalid request parameters",
					params: {
						limit: "expected an integer between 1 and 5000",
						offset: "expected an integer >= 0",
					},
				});
			});

			it("limit as array is invalid (limit=1&limit=2)", async () => {
				const app = makeApp(new SpyCourseService());
				const res = await request(app)
					.get("/api/v1/courses")
					.query({ limit: ["1", "2"] as any })
					.expect(400);

				expect(res.body).to.deep.equal({
					error: "Invalid request parameters",
					params: { limit: "expected an integer between 1 and 5000" },
				});
			});

			it("offset as array is invalid (offset=0&offset=1)", async () => {
				const app = makeApp(new SpyCourseService());
				const res = await request(app)
					.get("/api/v1/courses")
					.query({ offset: ["0", "1"] as any })
					.expect(400);

				expect(res.body).to.deep.equal({
					error: "Invalid request parameters",
					params: { offset: "expected an integer >= 0" },
				});
			});
		});

		describe("500 Internal Server Error", () => {
			it("if service throws non-HttpError, should become Internal Server Error", async () => {
				// custom service throwing plain Error from listCourses
				const svc: CourseService = {
					listCourses: async () => {
						throw new Error("boom");
					},
					getCourse: async () => null,
					upsertCourse: async () => ({ created: true, course: { id: "X", title: "t", dept: "d", code: "c" } }),
					deleteCourse: async () => ({ id: "X", deletedSections: 0 }),
				};

				const app = makeApp(svc);
				const res = await request(app).get("/api/v1/courses").expect(500);

				expect(res.body).to.deep.equal({ error: "Internal Server Error" });
			});
		});
	});

	describe("GET /api/v1/courses/:course", () => {
		it("200: returns the course when it exists", async () => {
			const c: Course = { id: "CPSC-310", title: "Software Eng", dept: "CPSC", code: "310" };
			const svc = new SpyCourseService({ getCourses: [c] });
			const app = makeApp(svc);

			const res = await request(app).get("/api/v1/courses/CPSC-310").expect(200);

			expect(res.body).to.deep.equal(courseDTO(c));
			expect(svc.getCalls).to.deep.equal(["CPSC-310"]);
		});

		it("200: course id passthrough supports hyphen/underscore", async () => {
			const c: Course = { id: "CPSC_310-2025W2", title: "X", dept: "CPSC", code: "310" };
			const svc = new SpyCourseService({ getCourses: [c] });
			const app = makeApp(svc);

			const res = await request(app).get("/api/v1/courses/CPSC_310-2025W2").expect(200);

			expect(res.body).to.deep.equal(courseDTO(c));
			expect(svc.getCalls).to.deep.equal(["CPSC_310-2025W2"]);
		});

		it("404: returns not found when course does not exist", async () => {
			const svc = new SpyCourseService({ getCourses: [] });
			const app = makeApp(svc);

			const res = await request(app).get("/api/v1/courses/NOPE").expect(404);

			expect(res.body).to.deep.equal({
				error: "Not Found",
				message: "no course with id 'NOPE'",
			});
			expect(svc.getCalls).to.deep.equal(["NOPE"]);
		});

		it("500: if service throws non-HttpError, should become Internal Server Error", async () => {
			const svc: CourseService = {
				listCourses: async () => ({ items: [], total: 0 }),
				getCourse: async () => {
					throw new Error("boom");
				},
				upsertCourse: async () => ({ created: true, course: { id: "X", title: "t", dept: "d", code: "c" } }),
				deleteCourse: async () => ({ id: "X", deletedSections: 0 }),
			};

			const app = makeApp(svc);
			const res = await request(app).get("/api/v1/courses/ANY").expect(500);

			expect(res.body).to.deep.equal({ error: "Internal Server Error" });
		});
	});

	describe("PUT /api/v1/courses/:course", () => {
		it("201: created => returns DTO body", async () => {
			const c: Course = { id: "C1", title: "T", dept: "D", code: "K" };
			const svc = new SpyCourseService({
				upsertRespById: [{ id: "C1", created: true, course: c }],
			});
			const app = makeApp(svc);

			const res = await request(app).put("/api/v1/courses/C1").send({ title: "T", dept: "D", code: "K" }).expect(201);

			expect(res.body).to.deep.equal(courseDTO(c));
			expect(svc.upsertCalls).to.deep.equal([{ id: "C1", payload: { title: "T", dept: "D", code: "K" } }]);
		});

		it("204: updated => no content", async () => {
			const c: Course = { id: "C2", title: "T2", dept: "D2", code: "K2" };
			const svc = new SpyCourseService({
				upsertRespById: [{ id: "C2", created: false, course: c }],
			});
			const app = makeApp(svc);

			const res = await request(app)
				.put("/api/v1/courses/C2")
				.send({ title: "T2", dept: "D2", code: "K2" })
				.expect(204);

			expect(res.text).to.equal("");
			expect(svc.upsertCalls).to.deep.equal([{ id: "C2", payload: { title: "T2", dept: "D2", code: "K2" } }]);
		});

		it("422: validation failed (missing required fields)", async () => {
			const svc = new SpyCourseService();
			const app = makeApp(svc);

			const res = await request(app).put("/api/v1/courses/C3").send({ title: "T" }).expect(422);

			expect(res.body).to.deep.equal({
				error: "Validation failed",
				fields: {
					dept: "required but missing",
					code: "required but missing",
				},
			});
			expect(svc.upsertCalls).to.deep.equal([]); // should not call service
		});

		it("422: validation failed (empty string)", async () => {
			const svc = new SpyCourseService();
			const app = makeApp(svc);

			const res = await request(app)
				.put("/api/v1/courses/C4")
				.send({ title: "  ", dept: "CPSC", code: "310" })
				.expect(422);

			expect(res.body).to.deep.equal({
				error: "Validation failed",
				fields: {
					title: "expected a string",
				},
			});
			expect(svc.upsertCalls).to.deep.equal([]); // should not call service
		});

		it("500: if service throws non-HttpError, should become Internal Server Error", async () => {
			const svc: CourseService = {
				listCourses: async () => ({ items: [], total: 0 }),
				getCourse: async () => null,
				upsertCourse: async () => {
					throw new Error("boom");
				},
				deleteCourse: async () => ({ id: "X", deletedSections: 0 }),
			};

			const app = makeApp(svc);
			const res = await request(app).put("/api/v1/courses/CC").send({ title: "T", dept: "D", code: "K" }).expect(500);

			expect(res.body).to.deep.equal({ error: "Internal Server Error" });
		});
	});

	describe("DELETE /api/v1/courses/:course", () => {
		it("200: returns metadata {id, deletedSections}", async () => {
			const svc = new SpyCourseService({
				deleteRespById: [{ id: "DEL", resp: { id: "DEL", deletedSections: 7 } }],
			});
			const app = makeApp(svc);

			const res = await request(app).delete("/api/v1/courses/DEL").expect(200);

			expect(res.body).to.deep.equal({ id: "DEL", deletedSections: 7 });
			expect(svc.deleteCalls).to.deep.equal(["DEL"]);
		});

		it("404: returns not found when course does not exist", async () => {
			const svc = new SpyCourseService({
				deleteRespById: [{ id: "NOPE", resp: null }],
			});
			const app = makeApp(svc);

			const res = await request(app).delete("/api/v1/courses/NOPE").expect(404);

			expect(res.body).to.deep.equal({
				error: "Not Found",
				message: "no course with id 'NOPE'",
			});
			expect(svc.deleteCalls).to.deep.equal(["NOPE"]);
		});

		it("500: if service throws non-HttpError, should become Internal Server Error", async () => {
			const svc: CourseService = {
				listCourses: async () => ({ items: [], total: 0 }),
				getCourse: async () => null,
				upsertCourse: async () => ({ created: true, course: { id: "X", title: "t", dept: "d", code: "c" } }),
				deleteCourse: async () => {
					throw new Error("boom");
				},
			};

			const app = makeApp(svc);
			const res = await request(app).delete("/api/v1/courses/ANY").expect(500);

			expect(res.body).to.deep.equal({ error: "Internal Server Error" });
		});
	});
});
