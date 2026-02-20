import type { Filter, Key, ValidatedQuery } from "./types";

type Row = Record<string, unknown>;

function matchesIS(value: string, pattern: string): boolean {
	// pattern 允许：abc, *abc, abc*, *abc*
	const startsStar = pattern.startsWith("*");
	const endsStar = pattern.endsWith("*");
	const core = pattern.replace(/^\*/, "").replace(/\*$/, "");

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
		out[c] = row[c];
	}
	return out;
}

export function executeQuery(data: Row[], q: ValidatedQuery): Row[] {
	// WHERE
	let results = data.filter((r) => evalFilter(q.where, r));

	// ORDER（排序在投影前后都行；这里先排序再投影）
	if (q.order) {
		const k = q.order;
		results = results.slice().sort((a, b) => {
			const av = a[k];
			const bv = b[k];
			if (typeof av === "number" && typeof bv === "number") return av - bv;
			if (typeof av === "string" && typeof bv === "string") return av.localeCompare(bv);
			return 0;
		});
	}

	// COLUMNS
	return results.map((r) => project(r, q.columns));
}
