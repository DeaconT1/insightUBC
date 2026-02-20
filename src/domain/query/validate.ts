import { HttpError } from "../../util/errors";
import type { Filter, Key, MField, SField, ValidatedQuery } from "./types";
import { StatusCodes } from "http-status-codes";

const M_FIELDS = new Set<MField>(["avg", "pass", "fail", "audit", "year"]);
const S_FIELDS = new Set<SField>(["title", "dept", "code", "instructor"]);

function bad(message: string): never {
	throw new HttpError(StatusCodes.BAD_REQUEST, {
		error: "Invalid query",
		message,
	});
}

function isPlainObject(x: unknown): x is Record<string, unknown> {
	return typeof x === "object" && x !== null && !Array.isArray(x);
}

function parseKey(k: unknown): Key | undefined {
	if (typeof k !== "string") return undefined;
	if (M_FIELDS.has(k as MField)) return k as MField;
	if (S_FIELDS.has(k as SField)) return k as SField;
	return undefined;
}

// "*" 只能出现在首/尾，不能在中间
function validateWildcard(s: string): void {
	const first = s.indexOf("*");
	if (first === -1) return;
	const last = s.lastIndexOf("*");
	// 允许：开头、结尾、两端都有；不允许：中间出现 *
	for (let i = 0; i < s.length; i++) {
		if (s[i] === "*") {
			const ok = i === 0 || i === s.length - 1;
			if (!ok) bad("IS asterisks can only be first or last character");
		}
	}
	// 例如 "**abc" 也会触发 i=1 非首/尾（长度>2），会判 invalid，符合“只能首尾”的严格要求
	// 如果你想允许 "**abc" 这种，需要放宽；目前按 spec 更严格实现。
	if (first !== 0 && last !== s.length - 1) {
		// 例如 "ab*cd" 会在上面循环被拦，但这里再兜底
		bad("IS asterisks can only be first or last character");
	}
}

function parseWhere(whereRaw: unknown): Filter {
	if (!isPlainObject(whereRaw)) bad("WHERE must be an object with at most one FILTER");

	const keys = Object.keys(whereRaw);
	if (keys.length === 0) return { kind: "ALL" };
	if (keys.length > 1) bad("WHERE must be an object with at most one FILTER");

	const k = keys[0];
	const v = whereRaw[k];

	return parseFilterObject(k, v);
}

function parseLogicFilter(kind: "AND" | "OR", v: unknown): Filter {
	if (!Array.isArray(v) || v.length === 0) bad(`${kind} must be a non-empty array of FILTER objects`);

	const filters: Filter[] = v.map((item) => {
		if (!isPlainObject(item)) bad(`${kind} must be a non-empty array of FILTER objects`);
		const ks = Object.keys(item);
		if (ks.length !== 1) bad(`${kind} must be a non-empty array of FILTER objects`);
		return parseFilterObject(ks[0], item[ks[0]]);
	});

	return { kind, filters };
}

function parseNotFilter(v: unknown): Filter {
	if (!isPlainObject(v)) bad("NOT must be a FILTER object");
	const ks = Object.keys(v);
	if (ks.length !== 1) bad("NOT must be a FILTER object");
	return { kind: "NOT", filter: parseFilterObject(ks[0], v[ks[0]]) };
}

function parseMCompFilter(op: "LT" | "GT" | "EQ", v: unknown): Filter {
	if (!isPlainObject(v)) bad(`${op} must be an object with one mfield of type number`);
	const ks = Object.keys(v);
	if (ks.length !== 1) bad(`${op} must be an object with one mfield of type number`);

	const key = ks[0];
	const parsed = parseKey(key);
	if (!parsed || !M_FIELDS.has(parsed as MField)) bad(`${op} must be an object with one mfield of type number`);

	const val = v[key];
	if (typeof val !== "number" || Number.isNaN(val)) bad(`${op} must be an object with one mfield of type number`);

	return { kind: "M", op, key: parsed as MField, value: val };
}

function parseIsFilter(v: unknown): Filter {
	if (!isPlainObject(v)) bad("IS must be an object with one sfield of type string");
	const ks = Object.keys(v);
	if (ks.length !== 1) bad("IS must be an object with one sfield of type string");

	const key = ks[0];
	const parsed = parseKey(key);
	if (!parsed || !S_FIELDS.has(parsed as SField)) bad("IS must be an object with one sfield of type string");

	const val = v[key];
	if (typeof val !== "string") bad("IS must be an object with one sfield of type string");

	validateWildcard(val);
	return { kind: "S", key: parsed as SField, pattern: val };
}

function parseFilterObject(k: string, v: unknown): Filter {
	if (k === "AND" || k === "OR") return parseLogicFilter(k, v);
	if (k === "NOT") return parseNotFilter(v);
	if (k === "LT" || k === "GT" || k === "EQ") return parseMCompFilter(k, v);
	if (k === "IS") return parseIsFilter(v);

	bad("WHERE must be an object with at most one FILTER");
}

function parseOptions(optionsRaw: unknown): { columns: Key[]; order?: Key } {
	if (!isPlainObject(optionsRaw)) bad("OPTIONS must be an object with COLUMNS and optional ORDER");

	const keys = Object.keys(optionsRaw);
	if (!keys.includes("COLUMNS")) bad("Missing COLUMNS");

	// 只允许 COLUMNS 和可选 ORDER
	for (const k of keys) {
		if (k !== "COLUMNS" && k !== "ORDER") bad("OPTIONS must be an object with COLUMNS and optional ORDER");
	}

	const columnsRaw = optionsRaw.COLUMNS;
	if (!Array.isArray(columnsRaw) || columnsRaw.length === 0) bad("Missing COLUMNS");

	const columns: Key[] = [];
	for (const c of columnsRaw) {
		const k = parseKey(c);
		if (!k) bad("Unknown key in COLUMNS");
		columns.push(k);
	}

	let order: Key | undefined;
	if ("ORDER" in optionsRaw) {
		const oRaw = optionsRaw.ORDER;
		const ok = parseKey(oRaw);
		if (!ok) bad("ORDER must be a key in COLUMNS");
		if (!columns.includes(ok)) bad("ORDER must be a key in COLUMNS");
		order = ok;
	}

	return { columns, order };
}

export function validateQuery(raw: unknown): ValidatedQuery {
	if (!isPlainObject(raw)) bad("Missing WHERE"); // 最接近 “不符合 EBNF” 的情况：没有对象
	if (!("WHERE" in raw)) bad("Missing WHERE");
	if (!("OPTIONS" in raw)) bad("Missing OPTIONS");

	const where = parseWhere(raw.WHERE);
	const { columns, order } = parseOptions(raw.OPTIONS);

	return { where, columns, order };
}
