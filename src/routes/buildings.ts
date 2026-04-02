import { Router } from "express";

import { createBuildingsController } from "../controllers/buildingsController";
import { asyncHandler } from "../util/async";
import type { BuildingService } from "../services/BuildingService";

const NOOP_ASYNC = async (): Promise<void> => {};

export function buildingsRouter(buildingService: BuildingService, onChanged: () => Promise<void> = NOOP_ASYNC): Router {
	const router = Router();
	const controller = createBuildingsController(buildingService, onChanged);

	router.get("/", asyncHandler(controller.listBuildings));
	router.get("/:building", asyncHandler(controller.getBuilding));
	router.get("/:building/rooms", asyncHandler(controller.listRooms));
	router.get("/:building/rooms/:room", asyncHandler(controller.getRoom));
	router.put("/:building", asyncHandler(controller.putBuilding));
	router.put("/:building/rooms/:room", asyncHandler(controller.putRoom));
	router.delete("/:building", asyncHandler(controller.deleteBuilding));
	router.delete("/:building/rooms/:room", asyncHandler(controller.deleteRoom));

	return router;
}
