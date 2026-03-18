import { EventEmitter } from "events";

import { expect } from "chai";
import JSZip from "jszip";

import {
	extractBuildingsFromTable,
	extractRoomsForBuilding,
	findBuildingTable,
	parseHtmlDocument,
	processBuildingSeeds,
	toBuildingRecord,
	toRoomRecord,
	type BuildingSeed,
} from "../../src/domain/datasets/facilitiesUpload";

const http = require("http") as typeof import("http");

describe("facilitiesUpload", () => {
	it("prefers the views-table that actually contains building rows", () => {
		const roomHref = "/rooms/101";
		const buildingHref = "discover.htm";
		const roomInfoHref = "http://example.com/room";
		const html = `
			<html lang="en"><body>
				<table class="views-table">
					<tr>
						<td class="views-field-field-room-number"><a href="${roomHref}">101</a></td>
						<td class="views-field-field-room-capacity">120</td>
						<td class="views-field-field-room-furniture">Fixed Tables/Fixed Chairs</td>
						<td class="views-field-field-room-type">Tiered Large Group</td>
						<td class="views-field-nothing"><a href="${roomInfoHref}">More info</a></td>
					</tr>
				</table>
				<table class="views-table">
					<tr>
						<td class="views-field-title"><a href="${buildingHref}">DMP Building</a></td>
						<td class="views-field-field-building-code">DMP</td>
						<td class="views-field-field-building-address">6245 Agronomy Road V6T 1Z4</td>
					</tr>
				</table>
			</body></html>
		`;

		const table = findBuildingTable(parseHtmlDocument(html));
		expect(table).to.not.equal(undefined);
		expect(extractBuildingsFromTable(table)).to.deep.equal([
			{
				fullname: "DMP Building",
				shortname: "DMP",
				address: "6245 Agronomy Road V6T 1Z4",
				link: "discover.htm",
			},
		]);
	});

	it("skips building rows whose href does not point to a .htm file", () => {
		const html = `
			<html lang="en"><body>
				<table class="views-table">
					<tr>
						<td class="views-field-title"><a href="discover.html">HTML Building</a></td>
						<td class="views-field-field-building-code">BAD</td>
						<td class="views-field-field-building-address">123 Test Road</td>
					</tr>
					<tr>
						<td class="views-field-title"><a href="./discover.htm">HTM Building</a></td>
						<td class="views-field-field-building-code">GOOD</td>
						<td class="views-field-field-building-address">6245 Agronomy Road V6T 1Z4</td>
					</tr>
				</table>
			</body></html>
		`;

		const table = findBuildingTable(parseHtmlDocument(html));
		expect(table).to.not.equal(undefined);
		expect(extractBuildingsFromTable(table)).to.deep.equal([
			{
				fullname: "HTM Building",
				shortname: "GOOD",
				address: "6245 Agronomy Road V6T 1Z4",
				link: "./discover.htm",
			},
		]);
	});

	it("limits geolocation request concurrency while processing buildings", async () => {
		const zip = new JSZip();
		const buildings: BuildingSeed[] = Array.from({ length: 20 }, (_value, index) => ({
			fullname: `Building ${index}`,
			shortname: `B${index}`,
			address: `Address ${index}`,
			link: `missing-${index}.htm`,
		}));

		const originalGet = http.get;
		let activeRequests = 0;
		let maxActiveRequests = 0;

		(http as { get: typeof http.get }).get = ((...args: unknown[]) => {
			const callback = args[1] as ((res: unknown) => void) | undefined;
			const req = new EventEmitter() as EventEmitter & {
				destroy: () => void;
				setTimeout: (timeout: number, onTimeout: () => void) => EventEmitter;
			};
			req.destroy = (): void => undefined;
			req.setTimeout = (_timeout: number, _onTimeout: () => void): EventEmitter => req;

			const res = new EventEmitter() as EventEmitter & {
				statusCode: number;
				setEncoding: (encoding: string) => void;
			};
			res.statusCode = 200;
			res.setEncoding = (_encoding: string): void => undefined;

			activeRequests += 1;
			maxActiveRequests = Math.max(maxActiveRequests, activeRequests);

			setTimeout(() => {
				if (callback) callback(res);
				res.emit("data", JSON.stringify({ lat: 49.26, lon: -123.25 }));
				res.emit("end");
				activeRequests -= 1;
			}, 10);

			return req as unknown as import("http").ClientRequest;
		}) as typeof http.get;

		try {
			const processed = await processBuildingSeeds(zip, buildings);
			expect(processed).to.have.lengthOf(20);
			expect(maxActiveRequests).to.be.at.most(8);
		} finally {
			(http as { get: typeof http.get }).get = originalGet;
		}
	});

	it("retries transient geolocation transport failures before skipping a building", async () => {
		const zip = new JSZip();
		const buildings: BuildingSeed[] = [
			{
				fullname: "Earth Sciences Building",
				shortname: "ESB",
				address: "2207 Main Mall V6T 1Z4",
				link: "missing.htm",
			},
		];

		const originalGet = http.get;
		let requestCount = 0;

		(http as { get: typeof http.get }).get = ((...args: unknown[]) => {
			requestCount += 1;
			const callback = args[1] as ((res: unknown) => void) | undefined;
			const req = new EventEmitter() as EventEmitter & {
				destroy: () => void;
				setTimeout: (timeout: number, onTimeout: () => void) => EventEmitter;
			};
			req.destroy = (): void => undefined;
			req.setTimeout = (_timeout: number, _onTimeout: () => void): EventEmitter => req;

			if (requestCount === 1) {
				setTimeout(() => {
					req.emit("error", new Error("socket hang up"));
				}, 0);
				return req as unknown as import("http").ClientRequest;
			}

			const res = new EventEmitter() as EventEmitter & {
				statusCode: number;
				setEncoding: (encoding: string) => void;
			};
			res.statusCode = 200;
			res.setEncoding = (_encoding: string): void => undefined;

			setTimeout(() => {
				if (callback) callback(res);
				res.emit("data", JSON.stringify({ lat: 49.26274, lon: -123.25224 }));
				res.emit("end");
			}, 0);

			return req as unknown as import("http").ClientRequest;
		}) as typeof http.get;

		try {
			const processed = await processBuildingSeeds(zip, buildings);
			expect(requestCount).to.equal(2);
			expect(processed).to.have.lengthOf(1);
			expect(processed[0].geolocation).to.deep.equal({ lat: 49.26274, lon: -123.25224 });
		} finally {
			(http as { get: typeof http.get }).get = originalGet;
		}
	});

	it("resolves room pages when the building href starts with ./ and ends with .htm", async () => {
		const zip = new JSZip();
		zip.file(
			"campus/discover/buildings-and-classrooms/ACU.htm",
			`
				<html lang="en"><body>
					<table class="views-table">
						<tr>
							<td class="views-field-field-room-number"><a href="http://example.com/room">101</a></td>
							<td class="views-field-field-room-capacity">120</td>
							<td class="views-field-field-room-furniture">Fixed Tables/Fixed Chairs</td>
							<td class="views-field-field-room-type">Tiered Large Group</td>
							<td class="views-field-nothing"><a href="http://example.com/details">Details</a></td>
						</tr>
					</table>
				</body></html>
			`
		);

		const rooms = await extractRoomsForBuilding(zip, "./campus/discover/buildings-and-classrooms/ACU.htm");
		expect(rooms).to.deep.equal([
			{
				number: "101",
				seats: "120",
				furniture: "Fixed Tables/Fixed Chairs",
				type: "Tiered Large Group",
				href: "http://example.com/details",
			},
		]);
	});

	it("accepts empty optional room text fields but rejects missing ids or invalid seats", () => {
		expect(
			toRoomRecord("DMP", {
				number: "110",
				seats: "120",
				furniture: "   ",
				type: "   ",
				href: "",
			})
		).to.deep.equal({
			id: "DMP_110",
			building: "DMP",
			number: "110",
			seats: 120,
			type: "",
			furniture: "",
			href: "",
		});

		expect(
			toBuildingRecord(
				{
					fullname: "   ",
					shortname: "DMP",
					address: "6245 Agronomy Road V6T 1Z4",
					link: "./DMP.htm",
				},
				49.26125,
				-123.24807
			)
		).to.deep.equal({
			id: "DMP",
			name: "",
			address: "6245 Agronomy Road V6T 1Z4",
			lat: 49.26125,
			lon: -123.24807,
		});

		expect(
			toRoomRecord("DMP", {
				number: "110",
				seats: "-1",
				furniture: "Fixed Tables/Movable Chairs",
				type: "Tiered Large Group",
				href: "http://example.com/dmp110",
			})
		).to.equal(null);
	});
});
