// src/domain/query/execute.ts
import type { Filter, Key, ValidatedQuery } from "./types";

type Row = Record<string, unknown>;

function matchesIS(value: string, pattern: string): boolean {
	const startsStar = pattern.startsWith("*");
	const endsStar = pattern.endsWith("*");
	// Strip all leading and trailing asterisks (must match validate.ts hasOnlyEdgeAsterisks)
	const core = pattern.replace(/^\*+/, "").replace(/\*+$/, "");

	if (!startsStar && !endsStar) return value === core;
	if (startsStar && endsStar) return value.includes(core);
	if (startsStar) return value.endsWith(core);
	return value.startsWith(core);
}

function evalFilter(f: Filter, row: Row): boolean {
	switch (f.kind) {
		case "ALL":
			return true;

		case "AND":
			return f.filters.every((x) => evalFilter(x, row));

		case "OR":
			return f.filters.some((x) => evalFilter(x, row));

		case "NOT":
			return !evalFilter(f.filter, row);

		case "M": {
			const v = row[f.key];
			if (typeof v !== "number") return false;
			if (f.op === "LT") return v < f.value;
			if (f.op === "GT") return v > f.value;
			return v === f.value; // EQ
		}

		case "S": {
			const v = row[f.key];
			if (typeof v !== "string") return false;
			return matchesIS(v, f.pattern);
		}
	}
}

function project(row: Row, cols: Key[]): Row {
	const out: Row = {};
	for (const c of cols) {
		// Include all COLUMNS keys; use null for missing/undefined so they appear in JSON output
		const val = row[c];
		out[c] = val === undefined ? null : val;
	}
	return out;
}

function compareValues(a: unknown, b: unknown): number {
	if (typeof a === "number" && typeof b === "number") return a - b;
	if (typeof a === "string" && typeof b === "string") return a.localeCompare(b);
	return 0;
}

export function executeQuery(data: Row[], q: ValidatedQuery): Row[] {
	let results = data.filter((r) => evalFilter(q.where, r));

	if (q.order) {
		const k = q.order;
		results = results.slice().sort((a, b) => compareValues(a[k], b[k]));
	}

	return results.map((r) => project(r, q.columns));
}
