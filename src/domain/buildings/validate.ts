import type { BuildingPayload, RoomPayload } from "../../services/BuildingService";

export type ValidationOk<T> = { ok: true; value: T };
export type ValidationErr = { ok: false; fields: Record<string, string> };
export type ValidationResult<T> = ValidationOk<T> | ValidationErr;

function isPlainObject(x: unknown): x is Record<string, unknown> {
	return typeof x === "object" && x !== null && !Array.isArray(x);
}

function readString(fields: Record<string, string>, obj: Record<string, unknown>, key: string): string | null {
	const value = obj[key];
	if (value === undefined) {
		fields[key] = "required but missing";
		return null;
	}
	if (typeof value !== "string") {
		fields[key] = "expected a string";
		return null;
	}
	return value;
}

function readNumber(fields: Record<string, string>, obj: Record<string, unknown>, key: string): number | null {
	const value = obj[key];
	if (value === undefined) {
		fields[key] = "required but missing";
		return null;
	}
	if (typeof value !== "number" || !Number.isFinite(value)) {
		fields[key] = "expected a number";
		return null;
	}
	return value;
}

export function validateBuildingPayload(body: unknown): ValidationResult<BuildingPayload> {
	const fields: Record<string, string> = {};
	const obj = isPlainObject(body) ? body : {};

	const name = readString(fields, obj, "name");
	const address = readString(fields, obj, "address");
	const lat = readNumber(fields, obj, "lat");
	const lon = readNumber(fields, obj, "lon");

	if (Object.keys(fields).length > 0) return { ok: false, fields };
	return { ok: true, value: { name: name!, address: address!, lat: lat!, lon: lon! } };
}

function readNonNegativeNumber(
	fields: Record<string, string>,
	obj: Record<string, unknown>,
	key: string
): number | null {
	const value = obj[key];
	if (value === undefined) {
		fields[key] = "required but missing";
		return null;
	}
	if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || !Number.isInteger(value)) {
		fields[key] = "expected a number >= 0";
		return null;
	}
	return value;
}

export function validateRoomPayload(body: unknown, parentBuildingId: string): ValidationResult<RoomPayload> {
	const fields: Record<string, string> = {};
	const obj = isPlainObject(body) ? body : {};

	const building = readString(fields, obj, "building");
	if (building !== null && building !== parentBuildingId) {
		fields.building = "must match parent building in path";
	}

	const number = readString(fields, obj, "number");
	const type = readString(fields, obj, "type");
	const furniture = readString(fields, obj, "furniture");
	const href = readString(fields, obj, "href");
	const seats = readNonNegativeNumber(fields, obj, "seats");

	if (Object.keys(fields).length > 0) return { ok: false, fields };
	return {
		ok: true,
		value: {
			building: building!,
			number: number!,
			type: type!,
			furniture: furniture!,
			href: href!,
			seats: seats!,
		},
	};
}
