// src/routes/datasets.ts
import express, { type Request, type Response } from "express";
import multer from "multer";
import { StatusCodes } from "http-status-codes";

import { asyncHandler } from "../util/async";
import { HttpError } from "../util/errors";
import { DatasetService } from "../services/DatasetService";

const KB = 1024;
const MB = KB * KB;

const MAX_UPLOAD_SIZE_MB = 50;
const MAX_FILE_SIZE_BYTES = MAX_UPLOAD_SIZE_MB * MB;

const upload = multer({
	storage: multer.memoryStorage(),
	limits: { fileSize: MAX_FILE_SIZE_BYTES },
});

type DatasetUploadBody = { kind?: unknown };

function readKind(req: Request): string | undefined {
	const v = (req.body as DatasetUploadBody | undefined)?.kind;
	return typeof v === "string" ? v : undefined;
}

function validateUpload(kind: string | undefined, file: Express.Multer.File | undefined): void {
	const fields: Record<string, string> = {};

	if (kind !== "course_offerings") {
		fields.kind = "expected to be course_offerings";
	}

	if (!file?.buffer || file.buffer.length === 0) {
		fields.archive = "expected non-empty file";
	}

	if (Object.keys(fields).length > 0) {
		throw new HttpError(StatusCodes.UNPROCESSABLE_ENTITY, { error: "Validation failed", fields });
	}
}

export function datasetsRouter(datasetService: DatasetService): express.Router {
	const router = express.Router();

	// POST /api/v1/datasets
	router.post(
		"/",
		upload.single("archive"),
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const kind = readKind(req);
			const file = req.file;

			validateUpload(kind, file);

			const created = await datasetService.createUpload("course_offerings", file!.buffer);

			// spec: 202 + message "Dataset accepted for processing"
			res.status(StatusCodes.ACCEPTED).json(created);
		})
	);

	// GET /api/v1/datasets/:id
	router.get(
		"/:id",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const id = String(req.params.id);

			const job = await datasetService.getUpload(id);
			if (!job) {
				throw new HttpError(StatusCodes.NOT_FOUND, {
					error: "Not found",
					message: `no dataset with id '${id}'`,
				});
			}

			res.status(StatusCodes.OK).json(job);
		})
	);

	return router;
}
