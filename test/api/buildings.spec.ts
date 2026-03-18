import { expect } from "chai";
import request from "supertest";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import { StatusCodes } from "http-status-codes";

import { createApp } from "../../src/App";

describe("Buildings API", () => {
	let app: any;
	let datadir: string;

	beforeEach(async () => {
		datadir = await fs.mkdtemp(path.join(os.tmpdir(), "cpsc310-buildings-"));
		app = await createApp({ datadir });
	});

	afterEach(async () => {
		await fs.rm(datadir, { recursive: true, force: true });
	});

	describe("GET /api/v2/buildings", () => {
		it("200 returns an empty paginated list initially", async () => {
			const res = await request(app).get("/api/v2/buildings").expect(StatusCodes.OK);

			expect(res.body).to.deep.equal({
				items: [],
				total: 0,
				limit: 100,
				offset: 0,
			});
		});
	});

	describe("PUT and GET /api/v2/buildings/:building", () => {
		it("creates a building and returns it through the detail endpoint", async () => {
			const createRes = await request(app)
				.put("/api/v2/buildings/DMP")
				.send({
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				})
				.expect(StatusCodes.CREATED);

			expect(createRes.body).to.deep.equal({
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

			const getRes = await request(app).get("/api/v2/buildings/DMP").expect(StatusCodes.OK);
			expect(getRes.body).to.deep.equal(createRes.body);
		});

		it("updates an existing building and returns 204", async () => {
			await request(app)
				.put("/api/v2/buildings/DMP")
				.send({
					name: "Old Name",
					address: "Old Address",
					lat: 1,
					lon: 2,
				})
				.expect(StatusCodes.CREATED);

			await request(app)
				.put("/api/v2/buildings/DMP")
				.send({
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				})
				.expect(StatusCodes.NO_CONTENT);

			const getRes = await request(app).get("/api/v2/buildings/DMP").expect(StatusCodes.OK);
			expect(getRes.body.name).to.equal("Hugh Dempster Pavilion");
			expect(getRes.body.address).to.equal("6245 Agronomy Road V6T 1Z4");
		});
	});

	describe("PUT, GET and DELETE /api/v2/buildings/:building/rooms/:room", () => {
		it("creates, updates, lists and deletes a room under an existing building", async () => {
			await request(app)
				.put("/api/v2/buildings/DMP")
				.send({
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				})
				.expect(StatusCodes.CREATED);

			const created = await request(app)
				.put("/api/v2/buildings/DMP/rooms/DMP_101")
				.send({
					building: "DMP",
					number: "101",
					type: "Open Design General Purpose",
					furniture: "Classroom-Movable Tables & Chairs",
					href: "http://students.ubc.ca/campus/discover/buildings-and-classrooms/room/DMP-101",
					seats: 40,
				})
				.expect(StatusCodes.CREATED);

			expect(created.body).to.deep.equal({
				id: "DMP_101",
				building: "DMP",
				number: "101",
				type: "Open Design General Purpose",
				furniture: "Classroom-Movable Tables & Chairs",
				href: "http://students.ubc.ca/campus/discover/buildings-and-classrooms/room/DMP-101",
				seats: 40,
				links: {
					self: "/api/v2/buildings/DMP/rooms/DMP_101",
					building: "/api/v2/buildings/DMP",
				},
			});

			await request(app)
				.put("/api/v2/buildings/DMP/rooms/DMP_101")
				.send({
					building: "DMP",
					number: "101",
					type: "Tiered Large Group",
					furniture: "Fixed Tables/Movable Chairs",
					href: "http://students.ubc.ca/campus/discover/buildings-and-classrooms/room/DMP-101",
					seats: 60,
				})
				.expect(StatusCodes.NO_CONTENT);

			const listRes = await request(app).get("/api/v2/buildings/DMP/rooms").expect(StatusCodes.OK);
			expect(listRes.body.total).to.equal(1);
			expect(listRes.body.items[0]).to.deep.equal({
				id: "DMP_101",
				building: "DMP",
				number: "101",
				type: "Tiered Large Group",
				furniture: "Fixed Tables/Movable Chairs",
				href: "http://students.ubc.ca/campus/discover/buildings-and-classrooms/room/DMP-101",
				seats: 60,
				links: {
					self: "/api/v2/buildings/DMP/rooms/DMP_101",
					building: "/api/v2/buildings/DMP",
				},
			});

			const deleted = await request(app).delete("/api/v2/buildings/DMP/rooms/DMP_101").expect(StatusCodes.OK);
			expect(deleted.body).to.deep.equal({
				id: "DMP_101",
				building: "DMP",
				number: "101",
				type: "Tiered Large Group",
				furniture: "Fixed Tables/Movable Chairs",
				href: "http://students.ubc.ca/campus/discover/buildings-and-classrooms/room/DMP-101",
				seats: 60,
			});

			await request(app).get("/api/v2/buildings/DMP/rooms/DMP_101").expect(StatusCodes.NOT_FOUND);
		});

		it("rejects room creation when the parent building does not exist", async () => {
			const res = await request(app)
				.put("/api/v2/buildings/DMP/rooms/DMP_101")
				.send({
					building: "DMP",
					number: "101",
					type: "Open Design General Purpose",
					furniture: "Classroom-Movable Tables & Chairs",
					href: "http://students.ubc.ca/campus/discover/buildings-and-classrooms/room/DMP-101",
					seats: 40,
				})
				.expect(StatusCodes.NOT_FOUND);

			expect(res.body).to.deep.equal({
				error: "Not found",
				message: "no building with id 'DMP'",
			});
		});

		it("rejects room payloads whose building does not match the path", async () => {
			await request(app)
				.put("/api/v2/buildings/DMP")
				.send({
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				})
				.expect(StatusCodes.CREATED);

			const res = await request(app)
				.put("/api/v2/buildings/DMP/rooms/DMP_101")
				.send({
					building: "ANGU",
					number: "101",
					type: "Open Design General Purpose",
					furniture: "Classroom-Movable Tables & Chairs",
					href: "http://students.ubc.ca/campus/discover/buildings-and-classrooms/room/DMP-101",
					seats: 40,
				})
				.expect(StatusCodes.UNPROCESSABLE_ENTITY);

			expect(res.body).to.deep.equal({
				error: "Validation failed",
				fields: {
					building: "must match parent building in path",
				},
			});
		});
	});

	describe("DELETE /api/v2/buildings/:building", () => {
		it("deletes a building and reports the number of cascading room deletions", async () => {
			await request(app)
				.put("/api/v2/buildings/DMP")
				.send({
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				})
				.expect(StatusCodes.CREATED);

			await request(app)
				.put("/api/v2/buildings/DMP/rooms/DMP_101")
				.send({
					building: "DMP",
					number: "101",
					type: "Open Design General Purpose",
					furniture: "Classroom-Movable Tables & Chairs",
					href: "http://students.ubc.ca/campus/discover/buildings-and-classrooms/room/DMP-101",
					seats: 40,
				})
				.expect(StatusCodes.CREATED);

			const res = await request(app).delete("/api/v2/buildings/DMP").expect(StatusCodes.OK);
			expect(res.body).to.deep.equal({
				id: "DMP",
				name: "Hugh Dempster Pavilion",
				address: "6245 Agronomy Road V6T 1Z4",
				lat: 49.26125,
				lon: -123.24807,
				rooms: 1,
			});

			await request(app).get("/api/v2/buildings/DMP").expect(StatusCodes.NOT_FOUND);
			await request(app).get("/api/v2/buildings/DMP/rooms").expect(StatusCodes.NOT_FOUND);
		});
	});

	describe("Persistence", () => {
		it("persists buildings and rooms across app restarts", async () => {
			await request(app)
				.put("/api/v2/buildings/DMP")
				.send({
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				})
				.expect(StatusCodes.CREATED);

			await request(app)
				.put("/api/v2/buildings/DMP/rooms/DMP_110")
				.send({
					building: "DMP",
					number: "110",
					type: "Tiered Large Group",
					furniture: "Fixed Tables/Movable Chairs",
					href: "http://example.com/dmp110",
					seats: 120,
				})
				.expect(StatusCodes.CREATED);

			app = await createApp({ datadir });

			const buildingRes = await request(app).get("/api/v2/buildings/DMP").expect(StatusCodes.OK);
			expect(buildingRes.body).to.deep.equal({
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

			const roomRes = await request(app).get("/api/v2/buildings/DMP/rooms/DMP_110").expect(StatusCodes.OK);
			expect(roomRes.body).to.deep.equal({
				id: "DMP_110",
				building: "DMP",
				number: "110",
				type: "Tiered Large Group",
				furniture: "Fixed Tables/Movable Chairs",
				href: "http://example.com/dmp110",
				seats: 120,
				links: {
					self: "/api/v2/buildings/DMP/rooms/DMP_110",
					building: "/api/v2/buildings/DMP",
				},
			});
		});
	});
});
