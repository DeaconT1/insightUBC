// src/routes/datasets.ts
import express, { type NextFunction, type Request, type Response } from "express";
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

/**
 * 422 Validation failed:
 * - kind: expected to be course_offerings (缺失也按这个报错，跟 spec 示例一致)
 * - archive: expected non-empty file
 */
/**
 * 422 Validation failed:
 * 严格区分 "required but missing" 和 "expected to be..."
 */
function validateUpload(kind: string | undefined, file: Express.Multer.File | undefined): void {
	const fields: Record<string, string> = {};
	if (kind === undefined) {
		fields.kind = "required but missing";
	} else if (kind !== "course_offerings") {
		fields.kind = "expected to be course_offerings";
	}
	if (!file) {
		fields.archive = "required but missing";
	} else if (!file.buffer || file.buffer.length === 0) {
		fields.archive = "expected non-empty file";
	}

	if (Object.keys(fields).length > 0) {
		throw new HttpError(StatusCodes.UNPROCESSABLE_ENTITY, { error: "Validation failed", fields });
	}
}

function makeUploadArchiveMiddleware(): (req: Request, res: Response, next: NextFunction) => void {
	return (req: Request, res: Response, next: NextFunction): void => {
		void upload.single("archive")(req, res, (err: unknown) => {
			if (err) {
				const fields: Record<string, string> = {};
				const kind = readKind(req);
				if (kind === undefined) {
					fields.kind = "required but missing";
				} else if (kind !== "course_offerings") {
					fields.kind = "expected to be course_offerings";
				}

				// 如果 multer 解析崩溃，说明包裹坏了或没传，统一按没传处理
				fields.archive = "required but missing";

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
function registerPostDataset(
	router: express.Router,
	datasetService: DatasetService,
	uploadArchive: (req: Request, res: Response, next: NextFunction) => void
): void {
	router.post(
		"/",
		uploadArchive,
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const kind = readKind(req);
			const file = req.file;

			validateUpload(kind, file);

			// 到这里 kind 必然是 course_offerings
			const created = await datasetService.createUpload("course_offerings", file!.buffer);
			res.status(StatusCodes.ACCEPTED).json(created);
		})
	);
}

function registerGetDataset(router: express.Router, datasetService: DatasetService): void {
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
			const { id: jobId, status, kind, message, stats } = job;

			res.status(StatusCodes.OK).json({ id: jobId, status, kind, message, stats });
		})
	);
}

export function datasetsRouter(datasetService: DatasetService): express.Router {
	const router = express.Router();
	const uploadArchive = makeUploadArchiveMiddleware();
	registerPostDataset(router, datasetService, uploadArchive);
	registerGetDataset(router, datasetService);

	return router;
}
