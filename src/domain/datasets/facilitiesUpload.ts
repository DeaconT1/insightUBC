import path from "path";
import http from "http";

import JSZip from "jszip";
import * as parse5 from "parse5";

import type { StoredBuilding, StoredRoom } from "../../storage/schema";

const GEOLOCATION_BASE_URL = "http://cs310.students.cs.ubc.ca:11316/api/v1";
const TEAM_NUMBER = process.cwd().match(/project_team(\d+)/)?.[1] ?? "060";
const GEOLOCATION_CONCURRENCY = 4;
const GEOLOCATION_TIMEOUT_MS = 15000;
const GEOLOCATION_MAX_TRANSPORT_RETRIES = 2;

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

function readFiniteNumber(x: unknown): number | null {
	return typeof x === "number" && Number.isFinite(x) ? x : null;
}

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
		return parse5.parse(html) as HtmlNode;
	} catch {
		return null;
	}
}

function resolveZipPath(href: string): string {
	const [withoutHash] = href.split("#", 1);
	const [withoutQuery] = withoutHash.split("?", 1);
	return path.posix.normalize(withoutQuery.replace(/^\/+/, ""));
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

		if (!shortname) continue;
		buildings.push({ fullname, shortname, address, link });
	}
	return buildings;
}

export async function extractRoomsForBuilding(zip: JSZip, link: string): Promise<RoomSeed[]> {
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

function parseGeolocationPayload(rawData: string): { lat: number; lon: number } | null {
	try {
		const payload = JSON.parse(rawData);
		if (typeof payload === "object" && payload !== null && "error" in payload) return null;
		const lat = readFiniteNumber((payload as { lat?: unknown }).lat);
		const lon = readFiniteNumber((payload as { lon?: unknown }).lon);
		return lat === null || lon === null ? null : { lat, lon };
	} catch {
		return null;
	}
}

type GeolocationRequestResult =
	| { kind: "ok"; rawData: string }
	| { kind: "http_failure" }
	| { kind: "transport_failure" };

async function requestGeolocation(url: string): Promise<GeolocationRequestResult> {
	const HTTP_OK = 200;
	return await new Promise((resolve) => {
		const req = http.get(url, (res) => {
			if (res.statusCode !== HTTP_OK) {
				resolve({ kind: "http_failure" });
				return;
			}

			res.setEncoding("utf8");
			let rawData = "";
			res.on("data", (chunk) => {
				rawData += chunk;
			});
			res.on("end", () => resolve({ kind: "ok", rawData }));
		});
		req.setTimeout(GEOLOCATION_TIMEOUT_MS, () => {
			req.destroy();
			resolve({ kind: "transport_failure" });
		});
		req.on("error", () => resolve({ kind: "transport_failure" }));
	});
}

export async function geolocateAddress(address: string): Promise<{ lat: number; lon: number } | null> {
	const url = `${GEOLOCATION_BASE_URL}/project_team${TEAM_NUMBER}/${encodeURIComponent(address)}`;
	const attemptRequest = async (attempt: number): Promise<{ lat: number; lon: number } | null> => {
		const result = await requestGeolocation(url);
		if (result.kind === "ok") {
			return parseGeolocationPayload(result.rawData);
		}
		if (result.kind === "http_failure") {
			return null;
		}
		return attempt >= GEOLOCATION_MAX_TRANSPORT_RETRIES ? null : attemptRequest(attempt + 1);
	};

	return attemptRequest(0);
}

async function mapWithConcurrency<T, R>(
	items: T[],
	concurrency: number,
	worker: (item: T) => Promise<R>
): Promise<R[]> {
	const results: R[] = new Array(items.length);
	let nextIndex = 0;

	const runWorker = async (): Promise<void> => {
		const currentIndex = nextIndex;
		nextIndex += 1;
		if (currentIndex >= items.length) return;
		results[currentIndex] = await worker(items[currentIndex]);
		await runWorker();
	};

	const workerCount = Math.min(Math.max(concurrency, 1), items.length);
	await Promise.all(Array.from({ length: workerCount }, async () => runWorker()));
	return results;
}

export async function processBuildingSeeds(zip: JSZip, buildings: BuildingSeed[]): Promise<ProcessedBuilding[]> {
	return mapWithConcurrency(buildings, GEOLOCATION_CONCURRENCY, async (building) => {
		const rooms = await extractRoomsForBuilding(zip, building.link);
		const geolocation = await geolocateAddress(building.address);
		return { building, rooms, geolocation };
	});
}
