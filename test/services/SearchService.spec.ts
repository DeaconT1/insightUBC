import { expect } from "chai";

import { SearchService } from "../../src/services/SearchService";
import { HttpError } from "../../src/util/errors";

const courseRows = [
	{ dept: "cpsc", code: "310", title: "SE", instructor: "A", year: 2024, avg: 91, pass: 10, fail: 0, audit: 0 },
	{ dept: "cpsc", code: "310", title: "SE", instructor: "B", year: 2024, avg: 89, pass: 9, fail: 1, audit: 0 },
	{ dept: "math", code: "200", title: "Calc", instructor: "C", year: 2023, avg: 95, pass: 12, fail: 0, audit: 0 },
];

const facilityRows = [
	{
		lat: 49.26,
		lon: -123.25,
		seats: 120,
		name: "DMP",
		building: "DMP",
		address: "6245 Agronomy Road V6T 1Z4",
		number: "110",
		type: "Tiered Large Group",
		furniture: "Fixed Tables/Movable Chairs",
		href: "http://example.com/dmp110",
	},
	{
		lat: 49.26,
		lon: -123.25,
		seats: 80,
		name: "DMP",
		building: "DMP",
		address: "6245 Agronomy Road V6T 1Z4",
		number: "201",
		type: "Small Group",
		furniture: "Movable Tables/Chairs",
		href: "http://example.com/dmp201",
	},
	{
		lat: 49.27,
		lon: -123.24,
		seats: 150,
		name: "ANGU",
		building: "ANGU",
		address: "2053 Main Mall V6T 1Z2",
		number: "098",
		type: "Tiered Large Group",
		furniture: "Fixed Tables/Movable Chairs",
		href: "http://example.com/angu098",
	},
];

function makeSearchService(): SearchService {
	return new SearchService((kind) => (kind === "course_offerings" ? courseRows : facilityRows));
}

function expectInvalidQuery(fn: () => unknown, message: string): void {
	try {
		fn();
		expect.fail("expected query to throw");
	} catch (error) {
		expect(error).to.be.instanceOf(HttpError);
		const httpError = error as HttpError;
		expect(httpError.status).to.equal(400);
		expect(httpError.body).to.deep.equal({ error: "Invalid query", message });
	}
}

describe("SearchService v2 queries", () => {
	it("supports multi-key sorting for course_offerings", () => {
		const service = makeSearchService();
		const results = service.search("course_offerings", {
			WHERE: { GT: { avg: 88 } },
			OPTIONS: {
				COLUMNS: ["year", "dept", "avg"],
				ORDER: { dir: "UP", keys: ["year", "avg"] },
			},
		});

		expect(results).to.deep.equal([
			{ year: 2023, dept: "math", avg: 95 },
			{ year: 2024, dept: "cpsc", avg: 89 },
			{ year: 2024, dept: "cpsc", avg: 91 },
		]);
	});

	it("supports transformations for facilities", () => {
		const service = makeSearchService();
		const results = service.search("facilities", {
			WHERE: {},
			OPTIONS: {
				COLUMNS: ["name", "maxSeats", "roomCount"],
				ORDER: { dir: "DOWN", keys: ["maxSeats"] },
			},
			TRANSFORMATIONS: {
				GROUP: ["name"],
				APPLY: [{ maxSeats: { MAX: "seats" } }, { roomCount: { COUNT: "number" } }],
			},
		});

		expect(results).to.deep.equal([
			{ name: "ANGU", maxSeats: 150, roomCount: 1 },
			{ name: "DMP", maxSeats: 120, roomCount: 2 },
		]);
	});

	it("rejects mixing course and facilities fields", () => {
		const service = makeSearchService();
		expectInvalidQuery(
			() =>
				service.search("course_offerings", {
					WHERE: {},
					OPTIONS: { COLUMNS: ["dept", "name"] },
				}),
			"Cannot mix course_offerings and facilities fields in one query"
		);
	});

	it("rejects invalid transformation columns", () => {
		const service = makeSearchService();
		expectInvalidQuery(
			() =>
				service.search("facilities", {
					WHERE: {},
					OPTIONS: { COLUMNS: ["name", "seats"] },
					TRANSFORMATIONS: {
						GROUP: ["name"],
						APPLY: [{ maxSeats: { MAX: "seats" } }],
					},
				}),
			"When TRANSFORMATIONS is present, all COLUMNS must be in GROUP or APPLY"
		);
	});

	it("rejects multi-key ORDER keys that are not in COLUMNS", () => {
		const service = makeSearchService();
		expectInvalidQuery(
			() =>
				service.search("course_offerings", {
					WHERE: {},
					OPTIONS: {
						COLUMNS: ["dept", "avg"],
						ORDER: { dir: "UP", keys: ["avg", "year"] },
					},
				}),
			"All ORDER keys must be in COLUMNS"
		);
	});

	it("rejects invalid sort direction", () => {
		const service = makeSearchService();
		expectInvalidQuery(
			() =>
				service.search("course_offerings", {
					WHERE: {},
					OPTIONS: {
						COLUMNS: ["dept"],
						ORDER: { dir: "SIDEWAYS", keys: ["dept"] },
					},
				}),
			"Invalid sort direction (must be UP or DOWN)"
		);
	});

	it("rejects transformations without GROUP", () => {
		const service = makeSearchService();
		expectInvalidQuery(
			() =>
				service.search("facilities", {
					WHERE: {},
					OPTIONS: { COLUMNS: ["name"] },
					TRANSFORMATIONS: { APPLY: [] },
				}),
			"Missing GROUP in TRANSFORMATIONS"
		);
	});

	it("rejects transformations without APPLY", () => {
		const service = makeSearchService();
		expectInvalidQuery(
			() =>
				service.search("facilities", {
					WHERE: {},
					OPTIONS: { COLUMNS: ["name"] },
					TRANSFORMATIONS: { GROUP: ["name"] },
				}),
			"Missing APPLY in TRANSFORMATIONS"
		);
	});

	it("rejects empty GROUP arrays", () => {
		const service = makeSearchService();
		expectInvalidQuery(
			() =>
				service.search("facilities", {
					WHERE: {},
					OPTIONS: { COLUMNS: ["name"] },
					TRANSFORMATIONS: { GROUP: [], APPLY: [] },
				}),
			"GROUP must be a non-empty array"
		);
	});

	it("rejects non-array APPLY blocks", () => {
		const service = makeSearchService();
		expectInvalidQuery(
			() =>
				service.search("facilities", {
					WHERE: {},
					OPTIONS: { COLUMNS: ["name"] },
					TRANSFORMATIONS: {
						GROUP: ["name"],
						APPLY: { maxSeats: { MAX: "seats" } },
					},
				}),
			"APPLY must be an array"
		);
	});

	it("rejects invalid APPLYTOKEN values", () => {
		const service = makeSearchService();
		expectInvalidQuery(
			() =>
				service.search("facilities", {
					WHERE: {},
					OPTIONS: { COLUMNS: ["name", "maxSeats"] },
					TRANSFORMATIONS: {
						GROUP: ["name"],
						APPLY: [{ maxSeats: { MEDIAN: "seats" } }],
					},
				}),
			"Invalid APPLYTOKEN (must be MAX, MIN, AVG, COUNT, or SUM)"
		);
	});

	it("rejects MAX/MIN/AVG/SUM on string fields", () => {
		const service = makeSearchService();
		expectInvalidQuery(
			() =>
				service.search("facilities", {
					WHERE: {},
					OPTIONS: { COLUMNS: ["name", "maxName"] },
					TRANSFORMATIONS: {
						GROUP: ["name"],
						APPLY: [{ maxName: { MAX: "building" } }],
					},
				}),
			"MAX/MIN/AVG/SUM can only be applied to mfields"
		);
	});

	it("rejects APPLYRULEs with invalid keys", () => {
		const service = makeSearchService();
		expectInvalidQuery(
			() =>
				service.search("facilities", {
					WHERE: {},
					OPTIONS: { COLUMNS: ["name", "maxSeats"] },
					TRANSFORMATIONS: {
						GROUP: ["name"],
						APPLY: [{ maxSeats: { MAX: "capacity" } }],
					},
				}),
			"APPLYRULE must apply aggregation to a valid KEY"
		);
	});

	it("rejects duplicate applykeys", () => {
		const service = makeSearchService();
		expectInvalidQuery(
			() =>
				service.search("facilities", {
					WHERE: {},
					OPTIONS: { COLUMNS: ["name", "rooms"] },
					TRANSFORMATIONS: {
						GROUP: ["name"],
						APPLY: [{ rooms: { COUNT: "number" } }, { rooms: { COUNT: "href" } }],
					},
				}),
			"Duplicate applykey in APPLY"
		);
	});

	it("rejects empty applykeys and applykeys with underscores", () => {
		const service = makeSearchService();

		expectInvalidQuery(
			() =>
				service.search("facilities", {
					WHERE: {},
					OPTIONS: { COLUMNS: ["name", ""] },
					TRANSFORMATIONS: {
						GROUP: ["name"],
						APPLY: [{ "": { COUNT: "number" } }],
					},
				}),
			"applykey cannot be empty or contain underscore"
		);

		expectInvalidQuery(
			() =>
				service.search("facilities", {
					WHERE: {},
					OPTIONS: { COLUMNS: ["name", "room_count"] },
					TRANSFORMATIONS: {
						GROUP: ["name"],
						APPLY: [{ room_count: { COUNT: "number" } }],
					},
				}),
			"applykey cannot be empty or contain underscore"
		);
	});
});
