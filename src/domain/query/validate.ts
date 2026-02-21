// src/domain/query/validate.ts
import { StatusCodes } from "http-status-codes";
import { HttpError } from "../../util/errors";
import type { Filter, Key, MField, Query, SField, ValidatedQuery } from "./types";

const ERROR_INVALID_QUERY = "Invalid query" as const;

// === message enums (must match spec exactly) ===
const MSG_MISSING_WHERE = "Missing WHERE" as const;
const MSG_MISSING_OPTIONS = "Missing OPTIONS" as const;
const MSG_MISSING_COLUMNS = "Missing COLUMNS" as const;
const MSG_UNKNOWN_KEY_IN_COLUMNS = "Unknown key in COLUMNS" as const;
const MSG_ORDER_NOT_IN_COLUMNS = "ORDER must be a key in COLUMNS" as const;
const MSG_WHERE_SHAPE = "WHERE must be an object with at most one FILTER" as const;
const MSG_OPTIONS_SHAPE = "OPTIONS must be an object with COLUMNS and optional ORDER" as const;

const MSG_AND_SHAPE = "AND must be a non-empty array of FILTER objects" as const;
const MSG_OR_SHAPE = "OR must be a non-empty array of FILTER objects" as const;
const MSG_NOT_SHAPE = "NOT must be a FILTER object" as const;

const MSG_LT_SHAPE = "LT must be an object with one mfield of type number" as const;
const MSG_GT_SHAPE = "GT must be an object with one mfield of type number" as const;
const MSG_EQ_SHAPE = "EQ must be an object with one mfield of type number" as const;

const MSG_IS_SHAPE = "IS must be an object with one sfield of type string" as const;
const MSG_IS_ASTERISK = "IS asterisks can only be first or last character" as const;

// === allowed keys ===
const M_FIELDS: readonly MField[] = ["avg", "pass", "fail", "audit", "year"] as const;
const S_FIELDS: readonly SField[] = ["title", "dept", "code", "instructor"] as const;

function invalid(message: string): never {
	throw new HttpError(StatusCodes.BAD_REQUEST, { error: ERROR_INVALID_QUERY, message });
}

function isPlainObject(x: unknown): x is Record<string, unknown> {
	return typeof x === "object" && x !== null && !Array.isArray(x);
}

function isNumber(x: unknown): x is number {
	return typeof x === "number" && Number.isFinite(x);
}

function isString(x: unknown): x is string {
	return typeof x === "string";
}

function hasOnlyEdgeAsterisks(pattern: string): boolean {
	// valid: "abc", "*abc", "abc*", "*abc*"
	// invalid: "a*b", "**a*b**", "a**b" etc (any '*' inside the core)
	const core = pattern.replace(/^\*+/, "").replace(/\*+$/, "");
	return !core.includes("*");
}

function getKeys(obj: Record<string, unknown>): string[] {
	return Object.keys(obj);
}

function requireObjectAtMostOneKey(x: unknown, message: string): Record<string, unknown> {
	if (!isPlainObject(x)) invalid(message);
	const keys = getKeys(x);
	if (keys.length > 1) invalid(message);
	return x;
}

function requireObjectExactlyOneKey(x: unknown, message: string): { key: string; value: unknown } {
	if (!isPlainObject(x)) invalid(message);
	const keys = getKeys(x);
	if (keys.length !== 1) invalid(message);
	const key = keys[0];
	return { key, value: x[key] };
}

function asMField(key: string): MField | null {
	return (M_FIELDS as readonly string[]).includes(key) ? (key as MField) : null;
}

function asSField(key: string): SField | null {
	return (S_FIELDS as readonly string[]).includes(key) ? (key as SField) : null;
}

function parseWhere(whereRaw: unknown): Filter {
	// WHERE must be object with at most one FILTER
	const whereObj = requireObjectAtMostOneKey(whereRaw, MSG_WHERE_SHAPE);
	const keys = getKeys(whereObj);

	// empty WHERE => ALL
	if (keys.length === 0) return { kind: "ALL" };

	return parseFilterObject(whereObj);
}

function parseFilterObject(obj: Record<string, unknown>): Filter {
	const { key, value } = requireObjectExactlyOneKey(obj, MSG_WHERE_SHAPE);

	if (key === "AND") return parseAnd(value);
	if (key === "OR") return parseOr(value);
	if (key === "NOT") return parseNot(value);
	if (key === "LT") return parseMComp("LT", value);
	if (key === "GT") return parseMComp("GT", value);
	if (key === "EQ") return parseMComp("EQ", value);
	if (key === "IS") return parseSComp(value);

	// Unknown FILTER key -> treat as EBNF violation using WHERE shape bucket
	invalid(MSG_WHERE_SHAPE);
}

function parseAnd(v: unknown): Filter {
	const filters = parseFilterArray(v, MSG_AND_SHAPE);
	return { kind: "AND", filters };
}

function parseOr(v: unknown): Filter {
	const filters = parseFilterArray(v, MSG_OR_SHAPE);
	return { kind: "OR", filters };
}

function parseNot(v: unknown): Filter {
	if (!isPlainObject(v)) invalid(MSG_NOT_SHAPE);
	return { kind: "NOT", filter: parseFilterObject(v) };
}

function parseFilterArray(v: unknown, msg: string): Filter[] {
	if (!Array.isArray(v) || v.length === 0) invalid(msg);
	const out: Filter[] = [];
	for (const item of v) {
		if (!isPlainObject(item)) invalid(msg);
		out.push(parseFilterObject(item));
	}
	return out;
}

function parseMComp(op: "LT" | "GT" | "EQ", v: unknown): Filter {
	const msg = op === "LT" ? MSG_LT_SHAPE : op === "GT" ? MSG_GT_SHAPE : MSG_EQ_SHAPE;
	const { key, value } = requireObjectExactlyOneKey(v, msg);

	const mf = asMField(key);
	if (!mf || !isNumber(value)) invalid(msg);

	return { kind: "M", op, key: mf, value };
}

function parseSComp(v: unknown): Filter {
	const { key, value } = requireObjectExactlyOneKey(v, MSG_IS_SHAPE);

	const sf = asSField(key);
	if (!sf || !isString(value)) invalid(MSG_IS_SHAPE);

	if (!hasOnlyEdgeAsterisks(value)) invalid(MSG_IS_ASTERISK);

	return { kind: "S", key: sf, pattern: value };
}

function parseOptions(optionsRaw: unknown): { columns: Key[]; order?: Key } {
	// OPTIONS must be object with COLUMNS and optional ORDER
	if (!isPlainObject(optionsRaw)) invalid(MSG_OPTIONS_SHAPE);

	// ✅ NEW: reject extra keys
	for (const k of Object.keys(optionsRaw)) {
		if (k !== "COLUMNS" && k !== "ORDER") {
			invalid(MSG_OPTIONS_SHAPE);
		}
	}

	const colsRaw = optionsRaw.COLUMNS;
	if (colsRaw === undefined) invalid(MSG_MISSING_COLUMNS);
	if (!Array.isArray(colsRaw) || colsRaw.length === 0) invalid(MSG_MISSING_COLUMNS);

	const columns = parseColumns(colsRaw);

	const orderRaw = optionsRaw.ORDER;
	if (orderRaw === undefined) return { columns };

	if (!isString(orderRaw)) invalid(MSG_ORDER_NOT_IN_COLUMNS);

	const order = parseKey(orderRaw);
	if (!order) invalid(MSG_UNKNOWN_KEY_IN_COLUMNS);
	if (!columns.includes(order)) invalid(MSG_ORDER_NOT_IN_COLUMNS);

	return { columns, order };
}

function parseColumns(cols: unknown[]): Key[] {
	const out: Key[] = [];
	for (const c of cols) {
		if (!isString(c)) invalid(MSG_UNKNOWN_KEY_IN_COLUMNS);
		const key = parseKey(c);
		if (!key) invalid(MSG_UNKNOWN_KEY_IN_COLUMNS);
		out.push(key);
	}
	return out;
}

function parseKey(k: string): Key | null {
	const mf = asMField(k);
	if (mf) return mf;
	const sf = asSField(k);
	if (sf) return sf;
	return null;
}

export function validateQuery(raw: unknown): ValidatedQuery {
	if (!isPlainObject(raw)) invalid(MSG_MISSING_WHERE);

	const q = raw as Query;

	if (q.WHERE === undefined) invalid(MSG_MISSING_WHERE);
	if (q.OPTIONS === undefined) invalid(MSG_MISSING_OPTIONS);

	const where = parseWhere(q.WHERE);
	const { columns, order } = parseOptions(q.OPTIONS);

	return { where, columns, order };
}
