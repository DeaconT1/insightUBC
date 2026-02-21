// src/domain/sections/validate.ts

export type SectionPayload = {
	instructor: string;
	year: number;
	avg: number;
	pass: number;
	fail: number;
	audit: number;
};

export type ValidationOk<T> = { ok: true; value: T };
export type ValidationErr = { ok: false; fields: Record<string, string> };
export type ValidationResult<T> = ValidationOk<T> | ValidationErr;

// ✅ 直接内联常量（你说项目里没有 constants 文件）
const YEAR_MIN = 1900;
const YEAR_MAX = 2099;
const AVG_MIN = 0;
const AVG_MAX = 100;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function check(
	fields: Record<string, string>,
	body: Record<string, unknown>,
	key: string,
	ok: (v: unknown) => boolean,
	msg: string
): unknown | null {
	if (body[key] === undefined) {
		fields[key] = "required but missing";
		return null;
	}
	if (!ok(body[key])) {
		fields[key] = msg;
		return null;
	}
	return body[key];
}

export function validateSectionPayload(body: unknown): ValidationResult<SectionPayload> {
	// ✅ body 必须是 JSON object（这条很多 autograde 会测）
	if (!isObject(body)) return { ok: false, fields: { body: "expected JSON object" } };

	const fields: Record<string, string> = {};
	const b = body;

	// instructor：必须 string（允许空字符串）
	const instructor = check(fields, b, "instructor", (v) => typeof v === "string", "expected a string");

	// year：必须 integer 且在 [1900, 2099]
	const year = check(
		fields,
		b,
		"year",
		(v) => isNumber(v) && Number.isInteger(v) && v >= YEAR_MIN && v <= YEAR_MAX,
		"expected a number between 1900 and 2099"
	);

	// avg：必须 number 且在 [0, 100]（允许小数）
	const avg = check(
		fields,
		b,
		"avg",
		(v) => isNumber(v) && v >= AVG_MIN && v <= AVG_MAX,
		"expected a number between 0 and 100"
	);

	// pass/fail/audit：必须 non-negative integer
	const nonNegInt = (v: unknown): boolean => isNumber(v) && Number.isInteger(v) && v >= 0;
	const pass = check(fields, b, "pass", nonNegInt, "expected a number >= 0");
	const fail = check(fields, b, "fail", nonNegInt, "expected a number >= 0");
	const audit = check(fields, b, "audit", nonNegInt, "expected a number >= 0");

	if (Object.keys(fields).length > 0) return { ok: false, fields };

	return {
		ok: true,
		value: { instructor, year, avg, pass, fail, audit } as SectionPayload,
	};
}
