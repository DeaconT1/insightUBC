// src/services/SearchService.ts
import { StatusCodes } from "http-status-codes";
import { HttpError } from "../util/errors";
import { executeQuery } from "../domain/query/execute";
import { validateQuery } from "../domain/query/validate";

export type CourseOfferingRow = {
	dept: string;
	code: string;
	title: string;
	instructor: string;
	year: number;
	avg: number;
	pass: number;
	fail: number;
	audit: number;
};

// ✅ 统一常量，解决 no-magic-numbers
const MAX_RESULTS = 5000;
const STATUS_TOO_MANY_RESULTS = StatusCodes.REQUEST_TOO_LONG; // 413

export class SearchService {
	public constructor(private readonly getAllOfferings: () => CourseOfferingRow[]) {}

	public search(rawQuery: unknown): Array<Record<string, unknown>> {
		const vq = validateQuery(rawQuery); // 400 在这里抛

		const data = this.getAllOfferings();
		const results = executeQuery(data as Array<Record<string, unknown>>, vq);

		if (results.length > MAX_RESULTS) {
			throw new HttpError(STATUS_TOO_MANY_RESULTS, {
				error: "Too many results",
				message: `Query would return more than ${MAX_RESULTS} results`,
				limit: MAX_RESULTS,
			});
		}

		return results;
	}
}
