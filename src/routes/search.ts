// src/routes/search.ts
import express, { type Request, type Response } from "express";
import { StatusCodes } from "http-status-codes";
import { asyncHandler } from "../util/async";
import { HttpError } from "../util/errors";
import { SearchService } from "../services/SearchService";

type SearchBody = { kind?: unknown; query?: unknown };

type ValidSearchBody = {
	kind: "course_offerings";
	query: Record<string, unknown>;
};

function isPlainObject(x: unknown): x is Record<string, unknown> {
	return typeof x === "object" && x !== null && !Array.isArray(x);
}

/**
 * ✅ 按 spec 做 422：只负责 request body 的 required 字段/值域校验
 * - kind 缺失 -> "required but missing"
 * - kind 不等于 "course_offerings" -> "expected to be course_offerings"
 * - query 缺失或不是 object -> "required but missing"
 *
 * 注意：query DSL 的 EBNF 校验是 400，由 validateQuery 负责，不在这里做。
 */
function validateBody(raw: unknown): ValidSearchBody {
	const fields: Record<string, string> = {};

	// 关键修复：req.body 可能不是 object（甚至 undefined/null）
	const body: SearchBody = isPlainObject(raw) ? (raw as SearchBody) : {};

	const kind = body.kind;
	const query = body.query;

	// kind: required
	if (kind === undefined) {
		fields.kind = "required but missing";
	} else if (kind !== "course_offerings") {
		// kind 存在但值不对（包括非 string），统一按 expected
		fields.kind = "expected to be course_offerings";
	}

	// query: required object
	if (query === undefined || !isPlainObject(query)) {
		fields.query = "required but missing";
	}

	if (Object.keys(fields).length > 0) {
		throw new HttpError(StatusCodes.UNPROCESSABLE_ENTITY, { error: "Validation failed", fields });
	}

	return { kind: "course_offerings", query: query as Record<string, unknown> };
}

export function searchRouter(searchService: SearchService): express.Router {
	const router = express.Router();

	// POST /api/v1/search
	router.post(
		"/",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const { query } = validateBody(req.body);
			const result = searchService.search(query);
			res.status(StatusCodes.OK).json(result);
		})
	);

	return router;
}
