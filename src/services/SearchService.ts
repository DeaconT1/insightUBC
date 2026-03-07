import type { DatasetKind } from "../storage/schema";
import { HttpError } from "../util/errors";
import { executeQuery } from "../domain/query/execute";
import { validateQuery } from "../domain/query/validate";

type QueryRow = Record<string, unknown>;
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
	public constructor(private readonly getRows: (kind: DatasetKind) => QueryRow[]) {}

	public search(kind: DatasetKind, rawQuery: unknown): Array<Record<string, unknown>> {
		const validatedQuery = validateQuery(kind, rawQuery);
		const results = executeQuery(this.getRows(kind), validatedQuery);

		if (results.length > MAX_RESULTS) {
			throw new HttpError(STATUS_TOO_MANY_RESULTS, {
				error: TOO_MANY_RESULTS_ERROR,
				message: TOO_MANY_RESULTS_MESSAGE,
				limit: MAX_RESULTS,
			});
		}

		return results;
	}
}
