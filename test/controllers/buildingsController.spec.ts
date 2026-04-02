import { expect } from "chai";
import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";

import {
	EmptyBuildingService,
	type Building,
	type BuildingPayload,
	type Room,
	type RoomPayload,
} from "../../src/services/BuildingService";
import { HttpError } from "../../src/util/errors";

const { createBuildingsController } =
	require("../../src/controllers/buildingsController") as typeof import("../../src/controllers/buildingsController");

type ResponseDouble = Response & {
	statusCode?: number;
	jsonBody?: unknown;
	sendBody?: unknown;
};

type BuildingsServiceStub = {
	listBuildings: (limit: number, offset: number) => Promise<{ items: Building[]; total: number }>;
	getBuilding: (id: string) => Promise<Building | null>;
	listRooms: (buildingId: string, limit: number, offset: number) => Promise<{ items: Room[]; total: number }>;
	getRoom: (buildingId: string, roomId: string) => Promise<Room | null>;
	upsertRoom: (buildingId: string, roomId: string, payload: RoomPayload) => Promise<{ created: boolean; room: Room }>;
	deleteRoom: (buildingId: string, roomId: string) => Promise<Room | null>;
	upsertBuilding: (id: string, payload: BuildingPayload) => Promise<{ created: boolean; building: Building }>;
	deleteBuilding: (id: string) => Promise<(Building & { deletedRooms: number }) | null>;
};

type UpsertRoomResult = { created: boolean; room: Room };

function createRequestDouble(input: Partial<Request> = {}): Request {
	return {
		params: {},
		query: {},
		body: {},
		...input,
	} as Request;
}

function createResponseDouble(): ResponseDouble {
	const response = {} as ResponseDouble;

	response.status = (code: number): Response => {
		response.statusCode = code;
		return response;
	};

	response.json = (body: unknown): Response => {
		response.jsonBody = body;
		return response;
	};

	response.send = (body?: unknown): Response => {
		response.sendBody = body;
		return response;
	};

	return response;
}

async function expectHttpError(action: Promise<unknown>, status: number, body: Record<string, unknown>): Promise<void> {
	try {
		await action;
		throw new Error("Expected action to throw an HttpError");
	} catch (error) {
		expect(error).to.be.instanceOf(HttpError);
		const httpError = error as HttpError;
		expect(httpError.status).to.equal(status);
		expect(httpError.body).to.deep.equal(body);
	}
}

function createBuildingServiceStub(overrides: Partial<BuildingsServiceStub> = {}): BuildingsServiceStub {
	const base = new EmptyBuildingService();

	return {
		listBuildings:
			overrides.listBuildings ??
			(async (limit: number, offset: number): Promise<{ items: Building[]; total: number }> =>
				base.listBuildings(limit, offset)),
		getBuilding: overrides.getBuilding ?? (async (id: string): Promise<Building | null> => base.getBuilding(id)),
		listRooms:
			overrides.listRooms ??
			(async (buildingId: string, limit: number, offset: number): Promise<{ items: Room[]; total: number }> =>
				base.listRooms(buildingId, limit, offset)),
		getRoom:
			overrides.getRoom ??
			(async (buildingId: string, roomId: string): Promise<Room | null> => base.getRoom(buildingId, roomId)),
		upsertRoom:
			overrides.upsertRoom ??
			(async (buildingId: string, roomId: string, payload: RoomPayload): Promise<UpsertRoomResult> => {
				return base.upsertRoom(buildingId, roomId, payload);
			}),
		deleteRoom:
			overrides.deleteRoom ??
			(async (buildingId: string, roomId: string): Promise<Room | null> => base.deleteRoom(buildingId, roomId)),
		upsertBuilding:
			overrides.upsertBuilding ??
			(async (id: string, payload: BuildingPayload): Promise<{ created: boolean; building: Building }> =>
				base.upsertBuilding(id, payload)),
		deleteBuilding:
			overrides.deleteBuilding ??
			(async (id: string): Promise<(Building & { deletedRooms: number }) | null> => base.deleteBuilding(id)),
	};
}

describe("BuildingsController", () => {
	it("lists buildings with paginated DTOs", async () => {
		const service = createBuildingServiceStub({
			listBuildings: async () => ({
				items: [
					{ id: "DMP", name: "Hugh Dempster Pavilion", address: "6245 Agronomy Road", lat: 49.26125, lon: -123.24807 },
				],
				total: 1,
			}),
		});
		const controller = createBuildingsController(service, async () => undefined);
		const request = createRequestDouble({ query: { limit: "10", offset: "0" } });
		const response = createResponseDouble();

		await controller.listBuildings(request, response);

		expect(response.statusCode).to.equal(StatusCodes.OK);
		expect(response.jsonBody).to.deep.equal({
			items: [
				{
					id: "DMP",
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road",
					lat: 49.26125,
					lon: -123.24807,
					links: {
						self: "/api/v2/buildings/DMP",
						rooms: "/api/v2/buildings/DMP/rooms",
					},
				},
			],
			total: 1,
			limit: 10,
			offset: 0,
		});
	});

	it("returns a 404 when the requested building does not exist", async () => {
		const service = createBuildingServiceStub({
			getBuilding: async () => null,
		});
		const controller = createBuildingsController(service, async () => undefined);
		const request = createRequestDouble({ params: { building: "MISSING" } });

		await expectHttpError(controller.getBuilding(request, createResponseDouble()), StatusCodes.NOT_FOUND, {
			error: "Not found",
			message: "no building with id 'MISSING'",
		});
	});

	it("returns a 422 when building payload validation fails", async () => {
		let upsertCalls = 0;
		const service = createBuildingServiceStub({
			upsertBuilding: async () => {
				upsertCalls += 1;
				throw new Error("should not be called");
			},
		});
		const controller = createBuildingsController(service, async () => undefined);
		const request = createRequestDouble({
			params: { building: "DMP" },
			body: { name: "DMP" },
		});

		const invalidRequest = controller.putBuilding(request, createResponseDouble());
		await expectHttpError(invalidRequest, StatusCodes.UNPROCESSABLE_ENTITY, {
			error: "Validation failed",
			fields: {
				address: "required but missing",
				lat: "required but missing",
				lon: "required but missing",
			},
		});
		expect(upsertCalls).to.equal(0);
	});

	it("returns 204 for room updates and still triggers onChanged", async () => {
		let onChangedCalls = 0;
		const service = createBuildingServiceStub({
			getBuilding: async () => ({
				id: "DMP",
				name: "Hugh Dempster Pavilion",
				address: "6245 Agronomy Road",
				lat: 49.26125,
				lon: -123.24807,
			}),
			upsertRoom: async (_buildingId, roomId, payload) => ({
				created: false,
				room: { id: roomId, ...payload },
			}),
		});
		const controller = createBuildingsController(service, async () => {
			onChangedCalls += 1;
		});
		const request = createRequestDouble({
			params: { building: "DMP", room: "DMP_101" },
			body: {
				building: "DMP",
				number: "101",
				type: "Tiered Large Group",
				furniture: "Fixed Tables/Fixed Chairs",
				href: "http://example.com",
				seats: 120,
			},
		});
		const response = createResponseDouble();

		await controller.putRoom(request, response);

		expect(onChangedCalls).to.equal(1);
		expect(response.statusCode).to.equal(StatusCodes.NO_CONTENT);
		expect(response.sendBody).to.equal("");
	});

	it("returns the deleted building payload with removed room count", async () => {
		let onChangedCalls = 0;
		const service = createBuildingServiceStub({
			deleteBuilding: async () => ({
				id: "DMP",
				name: "Hugh Dempster Pavilion",
				address: "6245 Agronomy Road",
				lat: 49.26125,
				lon: -123.24807,
				deletedRooms: 12,
			}),
		});
		const controller = createBuildingsController(service, async () => {
			onChangedCalls += 1;
		});
		const request = createRequestDouble({ params: { building: "DMP" } });
		const response = createResponseDouble();

		await controller.deleteBuilding(request, response);

		expect(onChangedCalls).to.equal(1);
		expect(response.statusCode).to.equal(StatusCodes.OK);
		expect(response.jsonBody).to.deep.equal({
			id: "DMP",
			name: "Hugh Dempster Pavilion",
			address: "6245 Agronomy Road",
			lat: 49.26125,
			lon: -123.24807,
			rooms: 12,
		});
	});
});
