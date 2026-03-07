import { Router, type Request, type Response } from "express";
import { StatusCodes } from "http-status-codes";

import { asyncHandler } from "../util/async";
import { HttpError } from "../util/errors";
import { parsePagination } from "../util/pagination";
import type { Building, BuildingService, Room } from "../services/BuildingService";
import { validateBuildingPayload, validateRoomPayload } from "../domain/buildings/validate";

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

const NOT_FOUND_ERROR = "Not found";
const NOOP_ASYNC = async (): Promise<void> => {};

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

async function ensureBuildingExists(buildingService: BuildingService, buildingId: string): Promise<void> {
	const building = await buildingService.getBuilding(buildingId);
	if (!building) {
		throw new HttpError(StatusCodes.NOT_FOUND, {
			error: NOT_FOUND_ERROR,
			message: `no building with id '${buildingId}'`,
		});
	}
}

function registerGetBuildings(router: Router, buildingService: BuildingService): void {
	router.get(
		"/",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const { limit, offset } = parsePagination(req.query);
			const { items, total } = await buildingService.listBuildings(limit, offset);

			res.status(StatusCodes.OK).json({
				items: items.map(toBuildingDTO),
				total,
				limit,
				offset,
			});
		})
	);
}

function registerGetBuilding(router: Router, buildingService: BuildingService): void {
	router.get(
		"/:building",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const id = String(req.params.building);
			const building = await buildingService.getBuilding(id);
			if (!building) {
				throw new HttpError(StatusCodes.NOT_FOUND, {
					error: NOT_FOUND_ERROR,
					message: `no building with id '${id}'`,
				});
			}

			res.status(StatusCodes.OK).json(toBuildingDTO(building));
		})
	);
}

function registerGetRooms(router: Router, buildingService: BuildingService): void {
	router.get(
		"/:building/rooms",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const buildingId = String(req.params.building);
			await ensureBuildingExists(buildingService, buildingId);

			const { limit, offset } = parsePagination(req.query);
			const { items, total } = await buildingService.listRooms(buildingId, limit, offset);

			res.status(StatusCodes.OK).json({
				items: items.map(toRoomDTO),
				total,
				limit,
				offset,
			});
		})
	);
}

function registerGetRoom(router: Router, buildingService: BuildingService): void {
	router.get(
		"/:building/rooms/:room",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const buildingId = String(req.params.building);
			const roomId = String(req.params.room);
			await ensureBuildingExists(buildingService, buildingId);

			const room = await buildingService.getRoom(buildingId, roomId);
			if (!room) {
				throw new HttpError(StatusCodes.NOT_FOUND, {
					error: NOT_FOUND_ERROR,
					message: `no room with id '${roomId}'`,
				});
			}

			res.status(StatusCodes.OK).json(toRoomDTO(room));
		})
	);
}

function registerPutRoom(router: Router, buildingService: BuildingService, onChanged: () => Promise<void>): void {
	router.put(
		"/:building/rooms/:room",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const buildingId = String(req.params.building);
			const roomId = String(req.params.room);
			await ensureBuildingExists(buildingService, buildingId);

			const validation = validateRoomPayload(req.body, buildingId);
			if (!validation.ok) {
				throw new HttpError(StatusCodes.UNPROCESSABLE_ENTITY, {
					error: "Validation failed",
					fields: validation.fields,
				});
			}

			const { created, room } = await buildingService.upsertRoom(buildingId, roomId, validation.value);
			await onChanged();

			if (!created) {
				res.status(StatusCodes.NO_CONTENT).send("");
				return;
			}

			res.status(StatusCodes.CREATED).json(toRoomDTO(room));
		})
	);
}

function registerDeleteRoom(router: Router, buildingService: BuildingService, onChanged: () => Promise<void>): void {
	router.delete(
		"/:building/rooms/:room",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const buildingId = String(req.params.building);
			const roomId = String(req.params.room);
			await ensureBuildingExists(buildingService, buildingId);

			const room = await buildingService.deleteRoom(buildingId, roomId);
			if (!room) {
				throw new HttpError(StatusCodes.NOT_FOUND, {
					error: NOT_FOUND_ERROR,
					message: `no room with id '${roomId}'`,
				});
			}

			await onChanged();
			res.status(StatusCodes.OK).json({
				id: room.id,
				building: room.building,
				number: room.number,
				type: room.type,
				furniture: room.furniture,
				href: room.href,
				seats: room.seats,
			});
		})
	);
}

function registerPutBuilding(router: Router, buildingService: BuildingService, onChanged: () => Promise<void>): void {
	router.put(
		"/:building",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const id = String(req.params.building);
			const validation = validateBuildingPayload(req.body);
			if (!validation.ok) {
				throw new HttpError(StatusCodes.UNPROCESSABLE_ENTITY, {
					error: "Validation failed",
					fields: validation.fields,
				});
			}

			const { created, building } = await buildingService.upsertBuilding(id, validation.value);
			await onChanged();

			if (!created) {
				res.status(StatusCodes.NO_CONTENT).send("");
				return;
			}

			res.status(StatusCodes.CREATED).json(toBuildingDTO(building));
		})
	);
}

function registerDeleteBuilding(
	router: Router,
	buildingService: BuildingService,
	onChanged: () => Promise<void>
): void {
	router.delete(
		"/:building",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const id = String(req.params.building);
			const removed = await buildingService.deleteBuilding(id);
			if (!removed) {
				throw new HttpError(StatusCodes.NOT_FOUND, {
					error: NOT_FOUND_ERROR,
					message: `no building with id '${id}'`,
				});
			}

			await onChanged();
			res.status(StatusCodes.OK).json({
				id: removed.id,
				name: removed.name,
				address: removed.address,
				lat: removed.lat,
				lon: removed.lon,
				rooms: removed.deletedRooms,
			});
		})
	);
}

export function buildingsRouter(buildingService: BuildingService, onChanged: () => Promise<void> = NOOP_ASYNC): Router {
	const router = Router();
	registerGetBuildings(router, buildingService);
	registerGetBuilding(router, buildingService);
	registerGetRooms(router, buildingService);
	registerGetRoom(router, buildingService);
	registerPutBuilding(router, buildingService, onChanged);
	registerPutRoom(router, buildingService, onChanged);
	registerDeleteBuilding(router, buildingService, onChanged);
	registerDeleteRoom(router, buildingService, onChanged);
	return router;
}
