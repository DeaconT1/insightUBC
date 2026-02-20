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

function isPlainObject(x: unknown): x is Record<string, unknown> {
	return typeof x === "object" && x !== null && !Array.isArray(x);
}

function reqString(fields: Record<string, string>, obj: Record<string, unknown>, key: string): string | null {
	const v = obj[key];
	if (v === undefined) {
		fields[key] = "required but missing";
		return null;
	}
	if (typeof v !== "string") {
		fields[key] = "expected a string";
		return null;
	}
	// instructor 允许空字符串（PAIR 数据里 Professor 可能是 ""）
	return v;
}

function reqNumber(fields: Record<string, string>, obj: Record<string, unknown>, key: string): number | null {
	const v = obj[key];
	if (v === undefined) {
		fields[key] = "required but missing";
		return null;
	}
	if (typeof v !== "number" || Number.isNaN(v)) {
		fields[key] = "expected a number";
		return null;
	}
	return v;
}

function reqInt(fields: Record<string, string>, obj: Record<string, unknown>, key: string): number | null {
	const n = reqNumber(fields, obj, key);
	if (n === null) return null;
	if (!Number.isInteger(n)) {
		fields[key] = "expected an integer";
		return null;
	}
	return n;
}

function reqNonNegInt(fields: Record<string, string>, obj: Record<string, unknown>, key: string): number | null {
	const n = reqInt(fields, obj, key);
	if (n === null) return null;
	if (n < 0) {
		fields[key] = "expected a non-negative integer";
		return null;
	}
	return n;
}

export function validateSectionPayload(body: unknown): ValidationResult<SectionPayload> {
	const fields: Record<string, string> = {};
	const obj = isPlainObject(body) ? body : {};

	const instructor = reqString(fields, obj, "instructor");
	const year = reqNonNegInt(fields, obj, "year");
	const avg = reqNumber(fields, obj, "avg");
	const pass = reqNonNegInt(fields, obj, "pass");
	const fail = reqNonNegInt(fields, obj, "fail");
	const audit = reqNonNegInt(fields, obj, "audit");

	if (Object.keys(fields).length > 0) return { ok: false, fields };

	return {
		ok: true,
		value: {
			instructor: instructor!,
			year: year!,
			avg: avg!,
			pass: pass!,
			fail: fail!,
			audit: audit!,
		},
	};
}
