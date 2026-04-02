// src/routes/datasets.ts
import express, { type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { StatusCodes } from "http-status-codes";

import {
	buildUploadValidationFields,
	createDatasetsController,
	readDatasetKind,
	type DatasetsControllerOptions,
} from "../controllers/datasetsController";
import { asyncHandler } from "../util/async";
import { HttpError } from "../util/errors";
import { DatasetService } from "../services/DatasetService";

const upload = multer({
	storage: multer.memoryStorage(),
});

function makeUploadArchiveMiddleware(
	allowedKinds: DatasetsControllerOptions["allowedKinds"]
): (req: Request, res: Response, next: NextFunction) => void {
	return (req: Request, res: Response, next: NextFunction): void => {
		void upload.single("archive")(req, res, (err: unknown) => {
			if (err) {
				const fields = buildUploadValidationFields(readDatasetKind(req), undefined, allowedKinds);

				next(
					new HttpError(StatusCodes.UNPROCESSABLE_ENTITY, {
						error: "Validation failed",
						fields,
					})
				);
				return;
			}
			next();
		});
	};
}

export function datasetsRouter(datasetService: DatasetService, options: DatasetsControllerOptions): express.Router {
	const router = express.Router();
	const uploadArchive = makeUploadArchiveMiddleware(options.allowedKinds);
	const controller = createDatasetsController(datasetService, options);

	router.post("/", uploadArchive, asyncHandler(controller.postDataset));
	router.get("/:id", asyncHandler(controller.getDataset));

	return router;
}
