// src/domain/query/sort.ts
import type { Key } from "./types";

type Row = Record<string, unknown>;

function compareValues(a: unknown, b: unknown): number {
	if (typeof a === "number" && typeof b === "number") return a - b;
	if (typeof a === "string" && typeof b === "string") {
		if (a === b) return 0;
		return a < b ? -1 : 1;
	}
	return 0;
}

export function sortByKey(rows: Row[], key: Key): Row[] {
	// return a new array (do not mutate caller)
	return rows.slice().sort((a, b) => compareValues(a[key], b[key]));
}
