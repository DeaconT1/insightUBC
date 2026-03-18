import path from "path";

import JSZip from "jszip";
import * as parse5 from "parse5";

import type { StoredBuilding, StoredRoom } from "../../storage/schema";
import { geolocateAddress, mapWithConcurrency } from "./geolocation";

const GEOLOCATION_CONCURRENCY = 4;

type HtmlNode = {
	nodeName?: string;
	tagName?: string;
	value?: string;
	attrs?: Array<{ name: string; value: string }>;
	childNodes?: HtmlNode[];
};

const ROOM_CELL_CLASSES = [
	"views-field-field-room-number",
	"views-field-field-room-capacity",
	"views-field-field-room-furniture",
	"views-field-field-room-type",
	"views-field-nothing",
] as const;

const BUILDING_CELL_CLASSES = [
	"views-field-title",
	"views-field-field-building-code",
	"views-field-field-building-address",
] as const;

export type BuildingSeed = {
	fullname: string;
	shortname: string;
	address: string;
	link: string;
};

export type RoomSeed = {
	number: string;
	seats: string;
	furniture: string;
	type: string;
	href: string;
};

export type ProcessedBuilding = {
	building: BuildingSeed;
	rooms: RoomSeed[];
	geolocation: { lat: number; lon: number } | null;
};

function parseIntegerText(raw: string): number | null {
	const trimmed = raw.trim();
	if (!/^-?\d+$/.test(trimmed)) return null;
	const value = Number(trimmed);
	return Number.isInteger(value) ? value : null;
}

function getChildNodes(node: HtmlNode): HtmlNode[] {
	return Array.isArray(node.childNodes) ? node.childNodes : [];
}

function isElement(node: HtmlNode, tagName?: string): boolean {
	if (typeof node.tagName !== "string") return false;
	return tagName === undefined ? true : node.tagName === tagName;
}

function getAttr(node: HtmlNode, name: string): string | undefined {
	return node.attrs?.find((attr) => attr.name === name)?.value;
}

function hasClass(node: HtmlNode, className: string): boolean {
	const value = getAttr(node, "class");
	return value ? value.split(/\s+/).includes(className) : false;
}

function normalizeText(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

function getTextContent(node: HtmlNode): string {
	if (node.nodeName === "#text") {
		return typeof node.value === "string" ? node.value : "";
	}
	return getChildNodes(node)
		.map((child) => getTextContent(child))
		.join("");
}

function findElements(root: HtmlNode, predicate: (node: HtmlNode) => boolean): HtmlNode[] {
	const out: HtmlNode[] = [];
	const visit = (node: HtmlNode): void => {
		if (predicate(node)) out.push(node);
		for (const child of getChildNodes(node)) visit(child);
	};
	visit(root);
	return out;
}

function findFirstElement(root: HtmlNode, predicate: (node: HtmlNode) => boolean): HtmlNode | undefined {
	if (predicate(root)) return root;
	for (const child of getChildNodes(root)) {
		const found = findFirstElement(child, predicate);
		if (found) return found;
	}
	return undefined;
}

function findCellByClass(row: HtmlNode, className: string): HtmlNode | undefined {
	return findFirstElement(row, (node) => (isElement(node, "td") || isElement(node, "th")) && hasClass(node, className));
}

function rowHasAllClasses(row: HtmlNode, classes: readonly string[]): boolean {
	return classes.every((className) => findCellByClass(row, className) !== undefined);
}

function tableContainsRowFor(table: HtmlNode, classes: readonly string[]): boolean {
	const rows = findElements(table, (node) => isElement(node, "tr"));
	return rows.some((row) => rowHasAllClasses(row, classes));
}

function findViewsTables(root: HtmlNode): HtmlNode[] {
	return findElements(root, (node) => isElement(node, "table") && hasClass(node, "views-table"));
}

export function findBuildingTable(root: unknown): HtmlNode | undefined {
	const tables = findViewsTables(root as HtmlNode);
	return tables.find((table) => tableContainsRowFor(table, BUILDING_CELL_CLASSES)) ?? tables[0];
}

export function findRoomTable(root: unknown): HtmlNode | undefined {
	const tables = findViewsTables(root as HtmlNode);
	return tables.find((table) => tableContainsRowFor(table, ROOM_CELL_CLASSES));
}

function findAnchor(node: HtmlNode): HtmlNode | undefined {
	return findFirstElement(node, (candidate) => isElement(candidate, "a"));
}

export function parseHtmlDocument(html: string): HtmlNode | null {
	try {
		const parseErrors: string[] = [];
		const document = parse5.parse(html, {
			onParseError: (error) => {
				parseErrors.push(error.code);
			},
		}) as HtmlNode;
		const meaningfulErrors = parseErrors.filter((code) => code !== "missing-doctype");
		return meaningfulErrors.length === 0 ? document : null;
	} catch {
		return null;
	}
}

function resolveZipPath(href: string): string {
	const [withoutHash] = href.split("#", 1);
	const [withoutQuery] = withoutHash.split("?", 1);
	const withoutLeadingDots = withoutQuery.replace(/^(?:\.\/)+/, "");
	return path.posix.normalize(withoutLeadingDots.replace(/^\/+/, ""));
}

function isSupportedHtmlPath(href: string): boolean {
	return resolveZipPath(href).endsWith(".htm");
}

export function extractBuildingsFromTable(table: unknown): BuildingSeed[] {
	const rows = findElements(table as HtmlNode, (node) => isElement(node, "tr"));
	const buildings: BuildingSeed[] = [];

	for (const row of rows) {
		const titleCell = findCellByClass(row, "views-field-title");
		const codeCell = findCellByClass(row, "views-field-field-building-code");
		const addressCell = findCellByClass(row, "views-field-field-building-address");
		if (!titleCell || !codeCell || !addressCell) continue;

		const anchor = findAnchor(titleCell);
		if (!anchor) continue;

		const fullname = normalizeText(getTextContent(anchor));
		const shortname = normalizeText(getTextContent(codeCell));
		const address = normalizeText(getTextContent(addressCell));
		const link = normalizeText(getAttr(anchor, "href") ?? "");

		if (!shortname || !isSupportedHtmlPath(link)) continue;
		buildings.push({ fullname, shortname, address, link });
	}
	return buildings;
}

export async function extractRoomsForBuilding(zip: JSZip, link: string): Promise<RoomSeed[]> {
	if (!isSupportedHtmlPath(link)) return [];

	const file = zip.file(resolveZipPath(link));
	if (!file) return [];

	const html = await file.async("string").catch(() => null);
	if (html === null) return [];

	const document = parseHtmlDocument(html);
	if (!document) return [];

	const roomTable = findRoomTable(document);
	if (!roomTable) return [];

	const rows = findElements(roomTable, (node) => isElement(node, "tr"));
	const rooms: RoomSeed[] = [];
	for (const row of rows) {
		const numberCell = findCellByClass(row, "views-field-field-room-number");
		const seatsCell = findCellByClass(row, "views-field-field-room-capacity");
		const furnitureCell = findCellByClass(row, "views-field-field-room-furniture");
		const typeCell = findCellByClass(row, "views-field-field-room-type");
		const hrefCell = findCellByClass(row, "views-field-nothing");

		if (!numberCell || !seatsCell || !furnitureCell || !typeCell || !hrefCell) continue;

		const numberAnchor = findAnchor(numberCell);
		const hrefAnchor = findAnchor(hrefCell);
		if (!numberAnchor || !hrefAnchor) continue;

		const number = normalizeText(getTextContent(numberAnchor));
		const seats = normalizeText(getTextContent(seatsCell));
		const furniture = normalizeText(getTextContent(furnitureCell));
		const type = normalizeText(getTextContent(typeCell));
		const href = normalizeText(getAttr(hrefAnchor, "href") ?? "");

		rooms.push({ number, seats, furniture, type, href });
	}
	return rooms;
}

export function toBuildingRecord(seed: BuildingSeed, lat: number, lon: number): StoredBuilding | null {
	const name = normalizeText(seed.fullname);
	const address = normalizeText(seed.address);
	const id = normalizeText(seed.shortname);
	if (!id || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
	return { id, name, address, lat, lon };
}

export function toRoomRecord(buildingId: string, seed: RoomSeed): StoredRoom | null {
	const number = normalizeText(seed.number);
	const type = normalizeText(seed.type);
	const furniture = normalizeText(seed.furniture);
	const href = normalizeText(seed.href);
	const seats = parseIntegerText(seed.seats);

	if (!buildingId) return null;
	if (seats === null || seats < 0) return null;
	return { id: `${buildingId}_${number}`, building: buildingId, number, seats, type, furniture, href };
}

export function sameBuilding(left: StoredBuilding | undefined, right: StoredBuilding): boolean {
	return (
		!!left &&
		left.name === right.name &&
		left.address === right.address &&
		left.lat === right.lat &&
		left.lon === right.lon
	);
}

export function sameRoom(left: StoredRoom | undefined, right: StoredRoom): boolean {
	return (
		!!left &&
		left.building === right.building &&
		left.number === right.number &&
		left.seats === right.seats &&
		left.type === right.type &&
		left.furniture === right.furniture &&
		left.href === right.href
	);
}

export async function processBuildingSeeds(zip: JSZip, buildings: BuildingSeed[]): Promise<ProcessedBuilding[]> {
	return mapWithConcurrency(buildings, GEOLOCATION_CONCURRENCY, async (building: BuildingSeed) => {
		const rooms = await extractRoomsForBuilding(zip, building.link);
		const geolocation = await geolocateAddress(building.address);
		return { building, rooms, geolocation };
	});
}
