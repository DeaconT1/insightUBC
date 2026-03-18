import express, { type Request, type Response } from "express";
import { StatusCodes } from "http-status-codes";

import type { DatasetKind } from "../storage/schema";
import { asyncHandler } from "../util/async";
import { HttpError } from "../util/errors";
import { SearchService } from "../services/SearchService";

type SearchBody = { kind?: unknown; query?: unknown };
type SearchRouterOptions = { allowedKinds: DatasetKind[] };

function isPlainObject(x: unknown): x is Record<string, unknown> {
	return typeof x === "object" && x !== null && !Array.isArray(x);
}

function formatKindExpectation(allowedKinds: DatasetKind[]): string {
	return allowedKinds.length === 1
		? `expected to be ${allowedKinds[0]}`
		: `expected to be ${allowedKinds.slice(0, -1).join(", ")} or ${allowedKinds[allowedKinds.length - 1]}`;
}

function validateQueryField(fields: Record<string, string>, query: unknown): query is Record<string, unknown> {
	if (query === undefined) {
		fields.query = "required but missing";
		return false;
	}

	if (!isPlainObject(query)) {
		fields.query = "expected an object";
		return false;
	}

	return true;
}

function validateBody(
	raw: unknown,
	allowedKinds: DatasetKind[]
): { kind: DatasetKind; query: Record<string, unknown> } {
	const fields: Record<string, string> = {};
	const body: SearchBody = isPlainObject(raw) ? (raw as SearchBody) : {};

	if (body.kind === undefined) {
		fields.kind = "required but missing";
	} else if (typeof body.kind !== "string" || !allowedKinds.includes(body.kind as DatasetKind)) {
		fields.kind = formatKindExpectation(allowedKinds);
	}

	validateQueryField(fields, body.query);

	if (Object.keys(fields).length > 0) {
		throw new HttpError(StatusCodes.UNPROCESSABLE_ENTITY, { error: "Validation failed", fields });
	}

	return { kind: body.kind as DatasetKind, query: body.query as Record<string, unknown> };
}

export function searchRouter(
	searchService: SearchService,
	options: SearchRouterOptions = { allowedKinds: ["course_offerings"] }
): express.Router {
	const router = express.Router();

	router.post(
		"/",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const { kind, query } = validateBody(req.body, options.allowedKinds);
			res.status(StatusCodes.OK).json(searchService.search(kind, query));
		})
	);

	return router;
}
