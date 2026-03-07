import { expect } from "chai";

import { EmptyBuildingService } from "../../src/services/BuildingService";

describe("BuildingService", () => {
	it("lists buildings ordered by id ascending with pagination", async () => {
		const service = new EmptyBuildingService([
			{
				id: "DMP",
				name: "Hugh Dempster Pavilion",
				address: "6245 Agronomy Road V6T 1Z4",
				lat: 49.26125,
				lon: -123.24807,
			},
			{ id: "ANGU", name: "Angus Building", address: "2053 Main Mall V6T 1Z2", lat: 49.26486, lon: -123.25364 },
			{ id: "BUCH", name: "Buchanan", address: "1866 Main Mall V6T 1Z1", lat: 49.26874, lon: -123.25489 },
		]);

		const result = await service.listBuildings(2, 1);

		expect(result.total).to.equal(3);
		expect(result.items).to.deep.equal([
			{ id: "BUCH", name: "Buchanan", address: "1866 Main Mall V6T 1Z1", lat: 49.26874, lon: -123.25489 },
			{
				id: "DMP",
				name: "Hugh Dempster Pavilion",
				address: "6245 Agronomy Road V6T 1Z4",
				lat: 49.26125,
				lon: -123.24807,
			},
		]);
	});

	it("returns null for a missing building", async () => {
		const service = new EmptyBuildingService();
		expect(await service.getBuilding("DMP")).to.equal(null);
	});

	it("upserts and deletes buildings while cascading room count", async () => {
		const service = new EmptyBuildingService([{ id: "DMP", name: "Old", address: "Addr", lat: 1, lon: 2 }], {
			DMP: [
				{
					id: "DMP_110",
					building: "DMP",
					number: "110",
					seats: 120,
					type: "Tiered Large Group",
					furniture: "Fixed Tables/Movable Chairs",
					href: "http://example.com/dmp110",
				},
			],
		});

		const update = await service.upsertBuilding("DMP", {
			name: "Hugh Dempster Pavilion",
			address: "6245 Agronomy Road V6T 1Z4",
			lat: 49.26125,
			lon: -123.24807,
		});
		expect(update.created).to.equal(false);
		expect(update.building.name).to.equal("Hugh Dempster Pavilion");

		const removed = await service.deleteBuilding("DMP");
		expect(removed).to.deep.equal({
			id: "DMP",
			name: "Hugh Dempster Pavilion",
			address: "6245 Agronomy Road V6T 1Z4",
			lat: 49.26125,
			lon: -123.24807,
			deletedRooms: 1,
		});
	});

	it("lists rooms ordered by id ascending with pagination", async () => {
		const service = new EmptyBuildingService(
			[
				{
					id: "DMP",
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				},
			],
			{
				DMP: [
					{
						id: "DMP_201",
						building: "DMP",
						number: "201",
						seats: 80,
						type: "Small Group",
						furniture: "Movable Tables/Chairs",
						href: "http://example.com/dmp201",
					},
					{
						id: "DMP_110",
						building: "DMP",
						number: "110",
						seats: 120,
						type: "Tiered Large Group",
						furniture: "Fixed Tables/Movable Chairs",
						href: "http://example.com/dmp110",
					},
				],
			}
		);

		const result = await service.listRooms("DMP", 1, 0);
		expect(result.total).to.equal(2);
		expect(result.items).to.deep.equal([
			{
				id: "DMP_110",
				building: "DMP",
				number: "110",
				seats: 120,
				type: "Tiered Large Group",
				furniture: "Fixed Tables/Movable Chairs",
				href: "http://example.com/dmp110",
			},
		]);
	});

	it("gets a room within a building", async () => {
		const service = new EmptyBuildingService(
			[
				{
					id: "DMP",
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				},
			],
			{
				DMP: [
					{
						id: "DMP_110",
						building: "DMP",
						number: "110",
						seats: 120,
						type: "Tiered Large Group",
						furniture: "Fixed Tables/Movable Chairs",
						href: "http://example.com/dmp110",
					},
				],
			}
		);

		expect(await service.getRoom("DMP", "DMP_110")).to.deep.equal({
			id: "DMP_110",
			building: "DMP",
			number: "110",
			seats: 120,
			type: "Tiered Large Group",
			furniture: "Fixed Tables/Movable Chairs",
			href: "http://example.com/dmp110",
		});
		expect(await service.getRoom("DMP", "DMP_999")).to.equal(null);
	});

	it("upserts and deletes rooms", async () => {
		const service = new EmptyBuildingService([
			{
				id: "DMP",
				name: "Hugh Dempster Pavilion",
				address: "6245 Agronomy Road V6T 1Z4",
				lat: 49.26125,
				lon: -123.24807,
			},
		]);

		const created = await service.upsertRoom("DMP", "DMP_101", {
			building: "DMP",
			number: "101",
			type: "Open Design General Purpose",
			furniture: "Classroom-Movable Tables & Chairs",
			href: "http://students.ubc.ca/campus/discover/buildings-and-classrooms/room/DMP-101",
			seats: 40,
		});
		expect(created.created).to.equal(true);
		expect(created.room.id).to.equal("DMP_101");

		const updated = await service.upsertRoom("DMP", "DMP_101", {
			building: "DMP",
			number: "101",
			type: "Tiered Large Group",
			furniture: "Fixed Tables/Movable Chairs",
			href: "http://students.ubc.ca/campus/discover/buildings-and-classrooms/room/DMP-101",
			seats: 60,
		});
		expect(updated.created).to.equal(false);
		expect(updated.room.seats).to.equal(60);

		const deleted = await service.deleteRoom("DMP", "DMP_101");
		expect(deleted).to.deep.equal({
			id: "DMP_101",
			building: "DMP",
			number: "101",
			type: "Tiered Large Group",
			furniture: "Fixed Tables/Movable Chairs",
			href: "http://students.ubc.ca/campus/discover/buildings-and-classrooms/room/DMP-101",
			seats: 60,
		});
		expect(await service.getRoom("DMP", "DMP_101")).to.equal(null);
	});
});
