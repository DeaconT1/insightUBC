import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";

import type { DatasetService } from "../services/DatasetService";
import type { DatasetKind, UploadStats } from "../storage/schema";
import { HttpError } from "../util/errors";

type DatasetUploadBody = { kind?: unknown };
type UploadFile = { buffer: Buffer };
type UploadRequest = Request & { file?: UploadFile };

export type DatasetsControllerOptions = { allowedKinds: DatasetKind[] };

type DatasetUploadsService = Pick<DatasetService, "createUpload" | "getUpload">;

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
		buildings_added: "buildings_added" in stats ? stats.buildings_added : 0,
		buildings_modified: "buildings_modified" in stats ? stats.buildings_modified : 0,
		rooms_added: "rooms_added" in stats ? stats.rooms_added : 0,
		rooms_modified: "rooms_modified" in stats ? stats.rooms_modified : 0,
	};
}

export function readDatasetKind(req: Request): unknown {
	return (req.body as DatasetUploadBody | undefined)?.kind;
}

export function formatKindExpectation(allowedKinds: DatasetKind[]): string {
	return allowedKinds.length === 1
		? `expected to be ${allowedKinds[0]}`
		: `expected to be ${allowedKinds.slice(0, -1).join(", ")} or ${allowedKinds[allowedKinds.length - 1]}`;
}

export function buildUploadValidationFields(
	kind: unknown,
	file: UploadFile | undefined,
	allowedKinds: DatasetKind[]
): Record<string, string> {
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

	return fields;
}

function validateUpload(kind: unknown, file: UploadFile | undefined, allowedKinds: DatasetKind[]): DatasetKind {
	const fields = buildUploadValidationFields(kind, file, allowedKinds);
	if (Object.keys(fields).length > 0) {
		throw new HttpError(StatusCodes.UNPROCESSABLE_ENTITY, { error: "Validation failed", fields });
	}

	return kind as DatasetKind;
}

export type DatasetsController = {
	postDataset: (req: Request, res: Response) => Promise<void>;
	getDataset: (req: Request, res: Response) => Promise<void>;
};

export function createDatasetsController(
	datasetService: DatasetUploadsService,
	options: DatasetsControllerOptions
): DatasetsController {
	return {
		postDataset: async (req: Request, res: Response): Promise<void> => {
			const file = (req as UploadRequest).file;
			const kind = validateUpload(readDatasetKind(req), file, options.allowedKinds);
			const created = await datasetService.createUpload(kind, file!.buffer);
			res.status(StatusCodes.ACCEPTED).json(created);
		},

		getDataset: async (req: Request, res: Response): Promise<void> => {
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
		},
	};
}
