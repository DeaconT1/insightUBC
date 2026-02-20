// src/services/SearchService.ts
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

const MAX_RESULTS = 5000;
const STATUS_TOO_MANY_RESULTS = 413;

const TOO_MANY_RESULTS_ERROR = "Too many results" as const;
const TOO_MANY_RESULTS_MESSAGE = "Query would return more than 5000 results" as const;

export class SearchService {
	public constructor(private readonly getAllOfferings: () => CourseOfferingRow[]) {}

	public search(rawQuery: unknown): Array<Record<string, unknown>> {
		const vq = validateQuery(rawQuery); // 400: Invalid query

		const data = this.getAllOfferings();
		const results = executeQuery(data as Array<Record<string, unknown>>, vq);

		if (results.length > MAX_RESULTS) {
			throw new HttpError(STATUS_TOO_MANY_RESULTS, {
				error: TOO_MANY_RESULTS_ERROR,
				message: TOO_MANY_RESULTS_MESSAGE, // 必须固定字符串
				limit: MAX_RESULTS,
			});
		}

		return results;
	}
}
