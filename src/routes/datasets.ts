// src/routes/datasets.ts
import express, { type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { StatusCodes } from "http-status-codes";

import { asyncHandler } from "../util/async";
import { HttpError } from "../util/errors";
import { DatasetService } from "../services/DatasetService";
import type { DatasetKind, UploadStats } from "../storage/schema";

const KB = 1024;
const MB = KB * KB;

const MAX_UPLOAD_SIZE_MB = 50;
const MAX_FILE_SIZE_BYTES = MAX_UPLOAD_SIZE_MB * MB;

const upload = multer({
	storage: multer.memoryStorage(),
	limits: { fileSize: MAX_FILE_SIZE_BYTES },
});

type DatasetUploadBody = { kind?: unknown };
type DatasetsRouterOptions = { allowedKinds: DatasetKind[] };

function readKind(req: Request): unknown {
	return (req.body as DatasetUploadBody | undefined)?.kind;
}

function formatKindExpectation(allowedKinds: DatasetKind[]): string {
	return allowedKinds.length === 1
		? `expected to be ${allowedKinds[0]}`
		: `expected to be ${allowedKinds.slice(0, -1).join(", ")} or ${allowedKinds[allowedKinds.length - 1]}`;
}

function selectStatsForKind(kind: DatasetKind, stats: UploadStats): UploadStats {
	if (kind === "course_offerings") {
		return {
			files_total: "files_total" in stats ? stats.files_total : 0,
			files_processed: "files_processed" in stats ? stats.files_processed : 0,
			files_skipped: "files_skipped" in stats ? stats.files_skipped : 0,
			courses_seen: "courses_seen" in stats ? stats.courses_seen : 0,
			courses_added: "courses_added" in stats ? stats.courses_added : 0,
			courses_modified: "courses_modified" in stats ? stats.courses_modified : 0,
			sections_seen: "sections_seen" in stats ? stats.sections_seen : 0,
			sections_added: "sections_added" in stats ? stats.sections_added : 0,
			sections_modified: "sections_modified" in stats ? stats.sections_modified : 0,
		};
	}

	return {
		buildings_seen: "buildings_seen" in stats ? stats.buildings_seen : 0,
		buildings_added: "buildings_added" in stats ? stats.buildings_added : 0,
		buildings_modified: "buildings_modified" in stats ? stats.buildings_modified : 0,
		rooms_seen: "rooms_seen" in stats ? stats.rooms_seen : 0,
		rooms_added: "rooms_added" in stats ? stats.rooms_added : 0,
		rooms_modified: "rooms_modified" in stats ? stats.rooms_modified : 0,
	};
}

function validateUpload(
	kind: unknown,
	file: Express.Multer.File | undefined,
	allowedKinds: DatasetKind[]
): DatasetKind {
	const fields: Record<string, string> = {};
	if (kind === undefined) {
		fields.kind = "required but missing";
	} else if (typeof kind !== "string" || !allowedKinds.includes(kind as DatasetKind)) {
		fields.kind = formatKindExpectation(allowedKinds);
	}
	if (!file) {
		fields.archive = "required but missing";
	} else if (!file.buffer || file.buffer.length === 0) {
		fields.archive = "expected non-empty file";
	}

	if (Object.keys(fields).length > 0) {
		throw new HttpError(StatusCodes.UNPROCESSABLE_ENTITY, { error: "Validation failed", fields });
	}

	return kind as DatasetKind;
}

function makeUploadArchiveMiddleware(
	allowedKinds: DatasetKind[]
): (req: Request, res: Response, next: NextFunction) => void {
	return (req: Request, res: Response, next: NextFunction): void => {
		void upload.single("archive")(req, res, (err: unknown) => {
			if (err) {
				const fields: Record<string, string> = {};
				const kind = readKind(req);
				if (kind === undefined) {
					fields.kind = "required but missing";
				} else if (typeof kind !== "string" || !allowedKinds.includes(kind as DatasetKind)) {
					fields.kind = formatKindExpectation(allowedKinds);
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
	uploadArchive: (req: Request, res: Response, next: NextFunction) => void,
	options: DatasetsRouterOptions
): void {
	router.post(
		"/",
		uploadArchive,
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const rawKind = readKind(req);
			const file = req.file;

			const kind = validateUpload(rawKind, file, options.allowedKinds);

			const created = await datasetService.createUpload(kind, file!.buffer);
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

			res.status(StatusCodes.OK).json({
				id: jobId,
				status,
				kind,
				message,
				stats: selectStatsForKind(kind, stats),
			});
		})
	);
}

export function datasetsRouter(datasetService: DatasetService, options: DatasetsRouterOptions): express.Router {
	const router = express.Router();
	const uploadArchive = makeUploadArchiveMiddleware(options.allowedKinds);
	registerPostDataset(router, datasetService, uploadArchive, options);
	registerGetDataset(router, datasetService);

	return router;
}
