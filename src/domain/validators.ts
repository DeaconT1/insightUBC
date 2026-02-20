// src/domain/validators.ts
import type { CoursePayload } from "../services/CourseService";

export type ValidationOk<T> = { ok: true; value: T };
export type ValidationErr = { ok: false; fields: Record<string, string> };
export type ValidationResult<T> = ValidationOk<T> | ValidationErr;

function isPlainObject(x: unknown): x is Record<string, unknown> {
	return typeof x === "object" && x !== null && !Array.isArray(x);
}

function readNonEmptyString(fields: Record<string, string>, obj: Record<string, unknown>, key: string): string | null {
	const v = obj[key];
	if (v === undefined) {
		fields[key] = "required but missing";
		return null;
	}
	if (typeof v !== "string" || v.trim().length === 0) {
		fields[key] = "expected a string";
		return null;
	}
	return v.trim();
}

export function validateCoursePayload(body: unknown): ValidationResult<CoursePayload> {
	const fields: Record<string, string> = {};
	const obj = isPlainObject(body) ? body : {};

	const title = readNonEmptyString(fields, obj, "title");
	const dept = readNonEmptyString(fields, obj, "dept");
	const code = readNonEmptyString(fields, obj, "code");

	if (Object.keys(fields).length > 0) return { ok: false, fields };
	return { ok: true, value: { title: title!, dept: dept!, code: code! } };
}
