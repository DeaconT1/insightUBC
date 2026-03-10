import Decimal from "decimal.js";

import type { ApplyRule, Filter, SortSpec, ValidatedQuery } from "./types";

type Row = Record<string, unknown>;

function matchesIS(value: string, pattern: string): boolean {
	const startsWithStar = pattern.startsWith("*");
	const endsWithStar = pattern.endsWith("*");
	const core = pattern.replace(/^\*+/, "").replace(/\*+$/, "");

	if (!startsWithStar && !endsWithStar) return value === core;
	if (startsWithStar && endsWithStar) return value.includes(core);
	if (startsWithStar) return value.endsWith(core);
	return value.startsWith(core);
}

function evalFilter(filter: Filter, row: Row): boolean {
	switch (filter.kind) {
		case "ALL":
			return true;
		case "AND":
			return filter.filters.every((child) => evalFilter(child, row));
		case "OR":
			return filter.filters.some((child) => evalFilter(child, row));
		case "NOT":
			return !evalFilter(filter.filter, row);
		case "M": {
			const value = row[filter.key];
			if (typeof value !== "number") return false;
			if (filter.op === "LT") return value < filter.value;
			if (filter.op === "GT") return value > filter.value;
			return value === filter.value;
		}
		case "S": {
			const value = row[filter.key];
			return typeof value === "string" && matchesIS(value, filter.pattern);
		}
	}
}

function projectRow(row: Row, columns: string[]): Row {
	const out: Row = {};
	for (const column of columns) {
		out[column] = row[column];
	}
	return out;
}

function compareValues(left: unknown, right: unknown): number {
	if (left === right) return 0;
	if (typeof left === "number" && typeof right === "number") return left < right ? -1 : 1;
	if (typeof left === "string" && typeof right === "string") return left < right ? -1 : 1;
	return 0;
}

function sortRows(rows: Row[], order: SortSpec): Row[] {
	const keys = order.kind === "single" ? [order.key] : order.keys;
	const direction = order.kind === "single" ? "UP" : order.dir;
	const multiplier = direction === "UP" ? 1 : -1;

	return rows.slice().sort((left, right) => {
		for (const key of keys) {
			const comparison = compareValues(left[key], right[key]);
			if (comparison !== 0) return comparison * multiplier;
		}
		return 0;
	});
}

function groupRows(rows: Row[], groupKeys: string[]): Map<string, Row[]> {
	const groups = new Map<string, Row[]>();
	for (const row of rows) {
		const groupKey = JSON.stringify(groupKeys.map((key) => row[key]));
		const existing = groups.get(groupKey);
		if (existing) {
			existing.push(row);
		} else {
			groups.set(groupKey, [row]);
		}
	}
	return groups;
}

function applyRule(rows: Row[], rule: ApplyRule): unknown {
	const values = rows.map((row) => row[rule.key]);
	switch (rule.token) {
		case "MAX":
			return Math.max(...(values as number[]));
		case "MIN":
			return Math.min(...(values as number[]));
		case "AVG": {
			let total = new Decimal(0);
			for (const value of values as number[]) {
				total = total.add(new Decimal(value));
			}
			const average = total.toNumber() / rows.length;
			return Number(average.toFixed(2));
		}
		case "SUM": {
			let total = new Decimal(0);
			for (const value of values as number[]) {
				total = total.add(new Decimal(value));
			}
			return Number(total.toNumber().toFixed(2));
		}
		case "COUNT":
			return new Set(values.map((value) => JSON.stringify(value))).size;
	}
}

function transformRows(rows: Row[], groupKeys: string[], applyRules: ApplyRule[]): Row[] {
	const groups = groupRows(rows, groupKeys);
	const out: Row[] = [];

	for (const group of groups.values()) {
		const base: Row = {};
		for (const groupKey of groupKeys) {
			base[groupKey] = group[0][groupKey];
		}
		for (const rule of applyRules) {
			base[rule.applyKey] = applyRule(group, rule);
		}
		out.push(base);
	}

	return out;
}

export function executeQuery(data: Row[], query: ValidatedQuery): Row[] {
	let rows = data.filter((row) => evalFilter(query.where, row));

	if (query.transformations) {
		rows = transformRows(rows, query.transformations.group, query.transformations.apply);
	}

	const projected = rows.map((row) => projectRow(row, query.columns));
	return query.order ? sortRows(projected, query.order) : projected;
}
