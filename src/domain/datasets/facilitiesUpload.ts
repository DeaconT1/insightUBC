import path from "path";

import JSZip from "jszip";
import * as parse5 from "parse5";

import type { StoredBuilding, StoredRoom } from "../../storage/schema";

const GEOLOCATION_BASE_URL = "http://cs310.students.cs.ubc.ca:11316/api/v1";
const TEAM_NUMBER = process.cwd().match(/project_team(\d+)/)?.[1] ?? "060";

type HtmlNode = {
	nodeName?: string;
	tagName?: string;
	value?: string;
	attrs?: Array<{ name: string; value: string }>;
	childNodes?: HtmlNode[];
};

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

function isPlainObject(x: unknown): x is Record<string, unknown> {
	return typeof x === "object" && x !== null && !Array.isArray(x);
}

function readFiniteNumber(x: unknown): number | null {
	return typeof x === "number" && Number.isFinite(x) ? x : null;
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

export function findViewsTable(root: unknown): HtmlNode | undefined {
	return findFirstElement(root as HtmlNode, (node) => isElement(node, "table") && hasClass(node, "views-table"));
}

// 🔪 修复 1：严格限制只找 td，防止错误解析 th (表头) 导致读取脏数据
function findCellByClass(row: HtmlNode, className: string): HtmlNode | undefined {
	return findFirstElement(row, (node) => isElement(node, "td") && hasClass(node, className));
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
	const normalized = path.posix.normalize(withoutQuery.replace(/^\.\/+/, "").replace(/^\/+/, ""));
	return normalized.startsWith("../") ? normalized.replace(/^(\.\.\/)+/, "") : normalized;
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
		const fullname = normalizeText(anchor ? getTextContent(anchor) : getTextContent(titleCell));
		const shortname = normalizeText(getTextContent(codeCell));
		const address = normalizeText(getTextContent(addressCell));
		const link = normalizeText(getAttr(anchor ?? titleCell, "href") ?? "");
		if (!fullname || !shortname || !address || !link) continue;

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

	const roomTable = findViewsTable(document);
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
		const number = normalizeText(numberAnchor ? getTextContent(numberAnchor) : getTextContent(numberCell));
		const seats = normalizeText(getTextContent(seatsCell));
		const furniture = normalizeText(getTextContent(furnitureCell));
		const type = normalizeText(getTextContent(typeCell));
		const href = normalizeText(getAttr(hrefAnchor ?? hrefCell, "href") ?? "");

		// 🔪 修复 2：绝对不能用 !seats 或者 !furniture 过滤！
		// 很多真实的教室没有列出家具，或者容量解析为 "" (之后变 0)，这些都是合法数据！
		// 只要有房间号 number，我们就当它是有效房间记录。
		if (!number) continue;

		rooms.push({ number, seats, furniture, type, href });
	}

	return rooms;
}

export function toBuildingRecord(seed: BuildingSeed, lat: number, lon: number): StoredBuilding | null {
	const name = normalizeText(seed.fullname);
	const address = normalizeText(seed.address);
	const id = normalizeText(seed.shortname);
	if (!id || !name || !address || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
	return { id, name, address, lat, lon };
}

export function toRoomRecord(buildingId: string, seed: RoomSeed): StoredRoom | null {
	const number = normalizeText(seed.number);
	const type = normalizeText(seed.type);
	const furniture = normalizeText(seed.furniture);
	const href = normalizeText(seed.href);
	const seats = Number(seed.seats);

	// 🔪 修复 3：放宽要求，允许 type, furniture, href 为空字符串，允许 seats 为 0！
	if (!buildingId || !number || !Number.isFinite(seats)) return null;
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

export async function geolocateAddress(address: string): Promise<{ lat: number; lon: number } | null> {
	const url = `${GEOLOCATION_BASE_URL}/project_team${TEAM_NUMBER}/${encodeURIComponent(address)}`;
	try {
		const response = await fetch(url);
		if (!response.ok) return null;

		const payload = (await response.json()) as unknown;
		if (!isPlainObject(payload) || typeof payload.error === "string") return null;

		const lat = readFiniteNumber(payload.lat);
		const lon = readFiniteNumber(payload.lon);
		return lat === null || lon === null ? null : { lat, lon };
	} catch {
		return null;
	}
}

export async function processBuildingSeeds(zip: JSZip, buildings: BuildingSeed[]): Promise<ProcessedBuilding[]> {
	return Promise.all(
		buildings.map(async (building) => {
			const [rooms, geolocation] = await Promise.all([
				extractRoomsForBuilding(zip, building.link),
				geolocateAddress(building.address),
			]);
			return { building, rooms, geolocation };
		})
	);
}
