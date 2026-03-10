import { StatusCodes } from "http-status-codes";

import type { DatasetKind } from "../../storage/schema";
import { HttpError } from "../../util/errors";
import type { ApplyRule, ApplyToken, Filter, Key, MField, Query, SField, SortSpec, ValidatedQuery } from "./types";

const ERROR_INVALID_QUERY = "Invalid query" as const;

const MSG_MISSING_WHERE = "Missing WHERE" as const;
const MSG_MISSING_OPTIONS = "Missing OPTIONS" as const;
const MSG_MISSING_COLUMNS = "Missing COLUMNS" as const;
const MSG_UNKNOWN_KEY_IN_COLUMNS = "Unknown key in COLUMNS" as const;
const MSG_ORDER_NOT_IN_COLUMNS = "ORDER must be a key in COLUMNS" as const;
const MSG_ALL_ORDER_KEYS_IN_COLUMNS = "All ORDER keys must be in COLUMNS" as const;
const MSG_INVALID_SORT_DIRECTION = "Invalid sort direction (must be UP or DOWN)" as const;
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
const MSG_CANNOT_MIX = "Cannot mix course_offerings and facilities fields in one query" as const;
const MSG_MISSING_GROUP = "Missing GROUP in TRANSFORMATIONS" as const;
const MSG_MISSING_APPLY = "Missing APPLY in TRANSFORMATIONS" as const;
const MSG_GROUP_NON_EMPTY = "GROUP must be a non-empty array" as const;
const MSG_APPLY_ARRAY = "APPLY must be an array" as const;
const MSG_GROUP_KEYS_IN_COLUMNS = "All GROUP keys must be in COLUMNS" as const;
const MSG_COLUMNS_GROUP_APPLY = "When TRANSFORMATIONS is present, all COLUMNS must be in GROUP or APPLY" as const;
const MSG_INVALID_APPLYTOKEN = "Invalid APPLYTOKEN (must be MAX, MIN, AVG, COUNT, or SUM)" as const;
const MSG_APPLYTOKEN_MFIELD = "MAX/MIN/AVG/SUM can only be applied to mfields" as const;
const MSG_INVALID_APPLYRULE_KEY = "APPLYRULE must apply aggregation to a valid KEY" as const;
const MSG_DUPLICATE_APPLYKEY = "Duplicate applykey in APPLY" as const;
const MSG_APPLYKEY_UNDERSCORE = "applykey cannot contain underscore" as const;

const COURSE_M_FIELDS = ["avg", "pass", "fail", "audit", "year"] as const;
const COURSE_S_FIELDS = ["title", "dept", "code", "instructor"] as const;
const FACILITIES_M_FIELDS = ["lat", "lon", "seats"] as const;
const FACILITIES_S_FIELDS = ["address", "building", "furniture", "href", "name", "number", "type"] as const;
const APPLY_TOKENS = ["MAX", "MIN", "AVG", "COUNT", "SUM"] as const;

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

function getKeys(obj: Record<string, unknown>): string[] {
	return Object.keys(obj);
}

function hasOnlyEdgeAsterisks(pattern: string): boolean {
	const core = pattern.replace(/^\*+/, "").replace(/\*+$/, "");
	return !core.includes("*");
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
	return { key: keys[0], value: x[keys[0]] };
}

function isCourseKey(key: string): boolean {
	return [...COURSE_M_FIELDS, ...COURSE_S_FIELDS].includes(key as never);
}

function isFacilitiesKey(key: string): boolean {
	return [...FACILITIES_M_FIELDS, ...FACILITIES_S_FIELDS].includes(key as never);
}

function parseKeyForKind(kind: DatasetKind, raw: string, unknownMessage: string): Key {
	if (kind === "course_offerings") {
		if (isCourseKey(raw)) return raw as Key;
		if (isFacilitiesKey(raw)) invalid(MSG_CANNOT_MIX);
		invalid(unknownMessage);
	}

	if (isFacilitiesKey(raw)) return raw as Key;
	if (isCourseKey(raw)) invalid(MSG_CANNOT_MIX);
	invalid(unknownMessage);
}

function parseMFieldForKind(kind: DatasetKind, raw: string, message: string): MField {
	const key = parseKeyForKind(kind, raw, message);
	if ([...COURSE_M_FIELDS, ...FACILITIES_M_FIELDS].includes(key as never)) return key as MField;
	invalid(message);
}

function parseSFieldForKind(kind: DatasetKind, raw: string, message: string): SField {
	const key = parseKeyForKind(kind, raw, message);
	if ([...COURSE_S_FIELDS, ...FACILITIES_S_FIELDS].includes(key as never)) return key as SField;
	invalid(message);
}

function parseWhere(kind: DatasetKind, whereRaw: unknown): Filter {
	const whereObj = requireObjectAtMostOneKey(whereRaw, MSG_WHERE_SHAPE);
	if (getKeys(whereObj).length === 0) return { kind: "ALL" };
	return parseFilterObject(kind, whereObj);
}

function parseFilterObject(kind: DatasetKind, obj: Record<string, unknown>): Filter {
	const { key, value } = requireObjectExactlyOneKey(obj, MSG_WHERE_SHAPE);
	if (key === "AND") return parseLogical(kind, value, "AND");
	if (key === "OR") return parseLogical(kind, value, "OR");
	if (key === "NOT") return parseNot(kind, value);
	if (key === "LT") return parseMComp(kind, "LT", value);
	if (key === "GT") return parseMComp(kind, "GT", value);
	if (key === "EQ") return parseMComp(kind, "EQ", value);
	if (key === "IS") return parseSComp(kind, value);
	invalid(MSG_WHERE_SHAPE);
}

function parseLogical(kind: DatasetKind, value: unknown, op: "AND" | "OR"): Filter {
	const message = op === "AND" ? MSG_AND_SHAPE : MSG_OR_SHAPE;
	if (!Array.isArray(value) || value.length === 0) invalid(message);
	const filters = value.map((item) => {
		if (!isPlainObject(item)) invalid(message);
		return parseFilterObject(kind, item);
	});
	return { kind: op, filters };
}

function parseNot(kind: DatasetKind, value: unknown): Filter {
	if (!isPlainObject(value)) invalid(MSG_NOT_SHAPE);
	return { kind: "NOT", filter: parseFilterObject(kind, value) };
}

function parseMComp(kind: DatasetKind, op: "LT" | "GT" | "EQ", value: unknown): Filter {
	const message = op === "LT" ? MSG_LT_SHAPE : op === "GT" ? MSG_GT_SHAPE : MSG_EQ_SHAPE;
	const { key, value: innerValue } = requireObjectExactlyOneKey(value, message);
	const mfield = parseMFieldForKind(kind, key, message);
	if (!isNumber(innerValue)) invalid(message);
	return { kind: "M", op, key: mfield, value: innerValue };
}

function parseSComp(kind: DatasetKind, value: unknown): Filter {
	const { key, value: innerValue } = requireObjectExactlyOneKey(value, MSG_IS_SHAPE);
	const sfield = parseSFieldForKind(kind, key, MSG_IS_SHAPE);
	if (!isString(innerValue)) invalid(MSG_IS_SHAPE);
	if (!hasOnlyEdgeAsterisks(innerValue)) invalid(MSG_IS_ASTERISK);
	return { kind: "S", key: sfield, pattern: innerValue };
}

function parseColumnsRaw(columnsRaw: unknown): string[] {
	if (!Array.isArray(columnsRaw) || columnsRaw.length === 0) invalid(MSG_MISSING_COLUMNS);
	if (columnsRaw.some((value) => !isString(value))) invalid(MSG_UNKNOWN_KEY_IN_COLUMNS);
	return columnsRaw as string[];
}

function parseOptionsShape(optionsRaw: unknown): { columns: string[]; orderRaw: unknown } {
	if (!isPlainObject(optionsRaw)) invalid(MSG_OPTIONS_SHAPE);
	for (const key of getKeys(optionsRaw)) {
		if (key !== "COLUMNS" && key !== "ORDER") invalid(MSG_OPTIONS_SHAPE);
	}

	if (optionsRaw.COLUMNS === undefined) invalid(MSG_MISSING_COLUMNS);
	return { columns: parseColumnsRaw(optionsRaw.COLUMNS), orderRaw: optionsRaw.ORDER };
}

function parseOptions(kind: DatasetKind, optionsRaw: unknown): { columns: string[]; order?: SortSpec } {
	const { columns, orderRaw } = parseOptionsShape(optionsRaw);
	const order = orderRaw === undefined ? undefined : parseOrder(orderRaw, columns);

	for (const column of columns) {
		parseKeyForKind(kind, column, MSG_UNKNOWN_KEY_IN_COLUMNS);
	}

	return { columns, order };
}

function parseOrder(orderRaw: unknown, columns: string[]): SortSpec {
	if (isString(orderRaw)) {
		if (!columns.includes(orderRaw)) invalid(MSG_ORDER_NOT_IN_COLUMNS);
		return { kind: "single", key: orderRaw };
	}

	if (!isPlainObject(orderRaw)) invalid(MSG_ORDER_NOT_IN_COLUMNS);
	const orderKeys = getKeys(orderRaw);
	if (orderKeys.length !== 2 || !orderKeys.includes("dir") || !orderKeys.includes("keys")) {
		invalid(MSG_ALL_ORDER_KEYS_IN_COLUMNS);
	}
	if (orderRaw.dir !== "UP" && orderRaw.dir !== "DOWN") invalid(MSG_INVALID_SORT_DIRECTION);
	if (!Array.isArray(orderRaw.keys) || orderRaw.keys.length === 0 || orderRaw.keys.some((key) => !isString(key))) {
		invalid(MSG_ALL_ORDER_KEYS_IN_COLUMNS);
	}

	const keys = orderRaw.keys as string[];
	if (keys.some((key) => !columns.includes(key))) {
		invalid(MSG_ALL_ORDER_KEYS_IN_COLUMNS);
	}

	return { kind: "multi", dir: orderRaw.dir, keys };
}

function parseGroup(kind: DatasetKind, groupRaw: unknown): Key[] {
	if (!Array.isArray(groupRaw) || groupRaw.length === 0 || groupRaw.some((item) => !isString(item))) {
		invalid(MSG_GROUP_NON_EMPTY);
	}
	return groupRaw.map((key) => parseKeyForKind(kind, key, MSG_COLUMNS_GROUP_APPLY));
}

function parseApplyToken(tokenRaw: string): ApplyToken {
	if ((APPLY_TOKENS as readonly string[]).includes(tokenRaw)) return tokenRaw as ApplyToken;
	invalid(MSG_INVALID_APPLYTOKEN);
}

function parseApply(kind: DatasetKind, applyRaw: unknown): ApplyRule[] {
	if (!Array.isArray(applyRaw)) invalid(MSG_APPLY_ARRAY);

	const applyRules: ApplyRule[] = [];
	const seenApplyKeys = new Set<string>();
	for (const ruleRaw of applyRaw) {
		const { key: applyKey, value } = requireObjectExactlyOneKey(ruleRaw, MSG_INVALID_APPLYRULE_KEY);
		if (applyKey.length === 0) invalid(MSG_INVALID_APPLYRULE_KEY);
		if (applyKey.includes("_")) invalid(MSG_APPLYKEY_UNDERSCORE);
		if (seenApplyKeys.has(applyKey)) invalid(MSG_DUPLICATE_APPLYKEY);
		seenApplyKeys.add(applyKey);

		const tokenObject = requireObjectExactlyOneKey(value, MSG_INVALID_APPLYRULE_KEY);
		const token = parseApplyToken(tokenObject.key);
		if (!isString(tokenObject.value)) invalid(MSG_INVALID_APPLYRULE_KEY);

		const key = parseKeyForKind(kind, tokenObject.value, MSG_INVALID_APPLYRULE_KEY);
		if (token !== "COUNT" && ![...COURSE_M_FIELDS, ...FACILITIES_M_FIELDS].includes(key as never)) {
			invalid(MSG_APPLYTOKEN_MFIELD);
		}

		applyRules.push({ applyKey, token, key });
	}

	return applyRules;
}

function parseTransformations(
	kind: DatasetKind,
	transformationsRaw: unknown,
	columns: string[],
	orderRaw: unknown
): { group: Key[]; apply: ApplyRule[]; order?: SortSpec } {
	if (!isPlainObject(transformationsRaw)) invalid(MSG_MISSING_GROUP);
	if (transformationsRaw.GROUP === undefined) invalid(MSG_MISSING_GROUP);
	if (transformationsRaw.APPLY === undefined) invalid(MSG_MISSING_APPLY);

	const group = parseGroup(kind, transformationsRaw.GROUP);
	const apply = parseApply(kind, transformationsRaw.APPLY);
	const applyKeys = new Set(apply.map((rule) => rule.applyKey));
	const groupKeys = new Set(group);

	for (const column of columns) {
		if (!applyKeys.has(column) && !groupKeys.has(column as Key)) invalid(MSG_COLUMNS_GROUP_APPLY);
	}
	for (const key of group) {
		if (!columns.includes(key)) invalid(MSG_GROUP_KEYS_IN_COLUMNS);
	}

	const order = orderRaw === undefined ? undefined : parseOrder(orderRaw, columns);
	return { group, apply, order };
}

export function validateQuery(kind: DatasetKind, raw: unknown): ValidatedQuery {
	if (!isPlainObject(raw)) invalid(MSG_MISSING_WHERE);

	const query = raw as Query;
	if (query.WHERE === undefined) invalid(MSG_MISSING_WHERE);
	if (query.OPTIONS === undefined) invalid(MSG_MISSING_OPTIONS);

	const where = parseWhere(kind, query.WHERE);
	const optionsRaw = query.OPTIONS;
	const { columns, orderRaw } = parseOptionsShape(optionsRaw);
	const transformations =
		query.TRANSFORMATIONS === undefined
			? undefined
			: parseTransformations(kind, query.TRANSFORMATIONS, columns, orderRaw);

	let order: SortSpec | undefined;
	if (transformations) {
		order = transformations.order;
	} else {
		const parsedOptions = parseOptions(kind, optionsRaw);
		order = parsedOptions.order;
	}

	if (!transformations) {
		for (const column of columns) {
			parseKeyForKind(kind, column, MSG_UNKNOWN_KEY_IN_COLUMNS);
		}
	}

	return {
		kind,
		where,
		columns,
		order,
		transformations: transformations ? { group: transformations.group, apply: transformations.apply } : undefined,
	};
}
