// src/util/pagination.ts
import { StatusCodes } from "http-status-codes";
import { HttpError } from "./errors";

export type Pagination = { limit: number; offset: number };

const DEFAULT_LIMIT = 100;
const DEFAULT_OFFSET = 0;
const MAX_LIMIT = 5000;

const LIMIT_ERR = `expected an integer between 1 and ${MAX_LIMIT}`;
const OFFSET_ERR = "expected an integer >= 0";

function oneQueryParam(q: unknown): string | undefined {
	// Express 的 req.query.xxx 可能是 string | string[] | undefined
	// 只接受单个 string；数组一律当无效
	return typeof q === "string" ? q : undefined;
}

function parseIntStrictString(s: string): number | undefined {
	if (!/^\d+$/.test(s)) return undefined;
	return Number(s);
}

export function parsePagination(query: unknown): Pagination {
	const params: Record<string, string> = {};

	let limit = DEFAULT_LIMIT;
	let offset = DEFAULT_OFFSET;

	const q = (query && typeof query === "object" ? (query as Record<string, unknown>) : {}) as Record<string, unknown>;

	const rawLimit = q.limit;
	const rawOffset = q.offset;

	const limitStr = oneQueryParam(rawLimit);
	const offsetStr = oneQueryParam(rawOffset);

	// 传了但不是单个 string（比如数组）=> invalid
	if (rawLimit !== undefined && limitStr === undefined) {
		params.limit = LIMIT_ERR;
	}
	if (rawOffset !== undefined && offsetStr === undefined) {
		params.offset = OFFSET_ERR;
	}

	if (limitStr !== undefined) {
		const v = parseIntStrictString(limitStr);
		if (v === undefined || v < 1 || v > MAX_LIMIT) params.limit = LIMIT_ERR;
		else limit = v;
	}

	if (offsetStr !== undefined) {
		const v = parseIntStrictString(offsetStr);
		if (v === undefined || v < 0) params.offset = OFFSET_ERR;
		else offset = v;
	}

	if (Object.keys(params).length > 0) {
		throw new HttpError(StatusCodes.BAD_REQUEST, { error: "Invalid request parameters", params });
	}

	return { limit, offset };
}
