import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";

import { validateBuildingPayload, validateRoomPayload } from "../domain/buildings/validate";
import type { Building, BuildingPayload, BuildingService, Room, RoomPayload } from "../services/BuildingService";
import { HttpError } from "../util/errors";
import { parsePagination } from "../util/pagination";

type BuildingDTO = {
	id: string;
	name: string;
	address: string;
	lat: number;
	lon: number;
	links: {
		self: string;
		rooms: string;
	};
};

type RoomDTO = {
	id: string;
	building: string;
	number: string;
	type: string;
	furniture: string;
	href: string;
	seats: number;
	links: {
		self: string;
		building: string;
	};
};

type DeletedRoomDTO = {
	id: string;
	building: string;
	number: string;
	type: string;
	furniture: string;
	href: string;
	seats: number;
};

type DeletedBuildingDTO = {
	id: string;
	name: string;
	address: string;
	lat: number;
	lon: number;
	rooms: number;
};

type BuildingsResourceService = Pick<
	BuildingService,
	| "listBuildings"
	| "getBuilding"
	| "listRooms"
	| "getRoom"
	| "upsertRoom"
	| "deleteRoom"
	| "upsertBuilding"
	| "deleteBuilding"
>;

export type BuildingsController = {
	listBuildings: (req: Request, res: Response) => Promise<void>;
	getBuilding: (req: Request, res: Response) => Promise<void>;
	listRooms: (req: Request, res: Response) => Promise<void>;
	getRoom: (req: Request, res: Response) => Promise<void>;
	putBuilding: (req: Request, res: Response) => Promise<void>;
	putRoom: (req: Request, res: Response) => Promise<void>;
	deleteBuilding: (req: Request, res: Response) => Promise<void>;
	deleteRoom: (req: Request, res: Response) => Promise<void>;
};

const NOT_FOUND_ERROR = "Not found";

function toBuildingDTO(building: Building): BuildingDTO {
	return {
		id: building.id,
		name: building.name,
		address: building.address,
		lat: building.lat,
		lon: building.lon,
		links: {
			self: `/api/v2/buildings/${building.id}`,
			rooms: `/api/v2/buildings/${building.id}/rooms`,
		},
	};
}

function toRoomDTO(room: Room): RoomDTO {
	return {
		id: room.id,
		building: room.building,
		number: room.number,
		type: room.type,
		furniture: room.furniture,
		href: room.href,
		seats: room.seats,
		links: {
			self: `/api/v2/buildings/${room.building}/rooms/${room.id}`,
			building: `/api/v2/buildings/${room.building}`,
		},
	};
}

function buildingNotFound(id: string): HttpError {
	return new HttpError(StatusCodes.NOT_FOUND, {
		error: NOT_FOUND_ERROR,
		message: `no building with id '${id}'`,
	});
}

function roomNotFound(id: string): HttpError {
	return new HttpError(StatusCodes.NOT_FOUND, {
		error: NOT_FOUND_ERROR,
		message: `no room with id '${id}'`,
	});
}

function validationFailed(fields: Record<string, string>): HttpError {
	return new HttpError(StatusCodes.UNPROCESSABLE_ENTITY, {
		error: "Validation failed",
		fields,
	});
}

async function requireBuilding(service: BuildingsResourceService, buildingId: string): Promise<Building> {
	const building = await service.getBuilding(buildingId);
	if (!building) {
		throw buildingNotFound(buildingId);
	}

	return building;
}

function createListBuildingsHandler(
	buildingService: BuildingsResourceService
): (req: Request, res: Response) => Promise<void> {
	return async (req: Request, res: Response): Promise<void> => {
		const { limit, offset } = parsePagination(req.query);
		const { items, total } = await buildingService.listBuildings(limit, offset);

		res.status(StatusCodes.OK).json({
			items: items.map(toBuildingDTO),
			total,
			limit,
			offset,
		});
	};
}

function createGetBuildingHandler(
	buildingService: BuildingsResourceService
): (req: Request, res: Response) => Promise<void> {
	return async (req: Request, res: Response): Promise<void> => {
		const buildingId = String(req.params.building);
		const building = await buildingService.getBuilding(buildingId);
		if (!building) {
			throw buildingNotFound(buildingId);
		}

		res.status(StatusCodes.OK).json(toBuildingDTO(building));
	};
}

function createListRoomsHandler(
	buildingService: BuildingsResourceService
): (req: Request, res: Response) => Promise<void> {
	return async (req: Request, res: Response): Promise<void> => {
		const buildingId = String(req.params.building);
		await requireBuilding(buildingService, buildingId);

		const { limit, offset } = parsePagination(req.query);
		const { items, total } = await buildingService.listRooms(buildingId, limit, offset);

		res.status(StatusCodes.OK).json({
			items: items.map(toRoomDTO),
			total,
			limit,
			offset,
		});
	};
}

function createGetRoomHandler(
	buildingService: BuildingsResourceService
): (req: Request, res: Response) => Promise<void> {
	return async (req: Request, res: Response): Promise<void> => {
		const buildingId = String(req.params.building);
		const roomId = String(req.params.room);
		await requireBuilding(buildingService, buildingId);

		const room = await buildingService.getRoom(buildingId, roomId);
		if (!room) {
			throw roomNotFound(roomId);
		}

		res.status(StatusCodes.OK).json(toRoomDTO(room));
	};
}

function createPutBuildingHandler(
	buildingService: BuildingsResourceService,
	onChanged: () => Promise<void>
): (req: Request, res: Response) => Promise<void> {
	return async (req: Request, res: Response): Promise<void> => {
		const buildingId = String(req.params.building);
		const validation = validateBuildingPayload(req.body);
		if (!validation.ok) {
			throw validationFailed(validation.fields);
		}

		const payload = validation.value as BuildingPayload;
		const { created, building } = await buildingService.upsertBuilding(buildingId, payload);
		await onChanged();

		if (!created) {
			res.status(StatusCodes.NO_CONTENT).send("");
			return;
		}

		res.status(StatusCodes.CREATED).json(toBuildingDTO(building));
	};
}

function createPutRoomHandler(
	buildingService: BuildingsResourceService,
	onChanged: () => Promise<void>
): (req: Request, res: Response) => Promise<void> {
	return async (req: Request, res: Response): Promise<void> => {
		const buildingId = String(req.params.building);
		const roomId = String(req.params.room);
		await requireBuilding(buildingService, buildingId);

		const validation = validateRoomPayload(req.body, buildingId);
		if (!validation.ok) {
			throw validationFailed(validation.fields);
		}

		const { created, room } = await buildingService.upsertRoom(buildingId, roomId, validation.value as RoomPayload);
		await onChanged();

		if (!created) {
			res.status(StatusCodes.NO_CONTENT).send("");
			return;
		}

		res.status(StatusCodes.CREATED).json(toRoomDTO(room));
	};
}

function createDeleteBuildingHandler(
	buildingService: BuildingsResourceService,
	onChanged: () => Promise<void>
): (req: Request, res: Response) => Promise<void> {
	return async (req: Request, res: Response): Promise<void> => {
		const buildingId = String(req.params.building);
		const removed = await buildingService.deleteBuilding(buildingId);
		if (!removed) {
			throw buildingNotFound(buildingId);
		}

		await onChanged();
		const body: DeletedBuildingDTO = {
			id: removed.id,
			name: removed.name,
			address: removed.address,
			lat: removed.lat,
			lon: removed.lon,
			rooms: removed.deletedRooms,
		};
		res.status(StatusCodes.OK).json(body);
	};
}

function createDeleteRoomHandler(
	buildingService: BuildingsResourceService,
	onChanged: () => Promise<void>
): (req: Request, res: Response) => Promise<void> {
	return async (req: Request, res: Response): Promise<void> => {
		const buildingId = String(req.params.building);
		const roomId = String(req.params.room);
		await requireBuilding(buildingService, buildingId);

		const room = await buildingService.deleteRoom(buildingId, roomId);
		if (!room) {
			throw roomNotFound(roomId);
		}

		await onChanged();
		const body: DeletedRoomDTO = {
			id: room.id,
			building: room.building,
			number: room.number,
			type: room.type,
			furniture: room.furniture,
			href: room.href,
			seats: room.seats,
		};
		res.status(StatusCodes.OK).json(body);
	};
}

export function createBuildingsController(
	buildingService: BuildingsResourceService,
	onChanged: () => Promise<void>
): BuildingsController {
	return {
		listBuildings: createListBuildingsHandler(buildingService),
		getBuilding: createGetBuildingHandler(buildingService),
		listRooms: createListRoomsHandler(buildingService),
		getRoom: createGetRoomHandler(buildingService),
		putBuilding: createPutBuildingHandler(buildingService, onChanged),
		putRoom: createPutRoomHandler(buildingService, onChanged),
		deleteBuilding: createDeleteBuildingHandler(buildingService, onChanged),
		deleteRoom: createDeleteRoomHandler(buildingService, onChanged),
	};
}
