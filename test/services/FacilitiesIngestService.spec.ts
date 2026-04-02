import { expect } from "chai";
import fs from "fs/promises";
import os from "os";
import path from "path";
import JSZip from "jszip";

import { FacilitiesIngestService } from "../../src/services/datasets/FacilitiesIngestService";
import { DiskStore } from "../../src/storage/DiskStore";

async function makeFacilitiesIngestService(): Promise<FacilitiesIngestService> {
	const datadir = await fs.mkdtemp(path.join(os.tmpdir(), "facilities-ingest-"));
	const store = new DiskStore(datadir);
	await store.init();
	return new FacilitiesIngestService(store);
}

describe("FacilitiesIngestService", () => {
	it("returns a failure message when index.htm has no building table", async () => {
		const service = await makeFacilitiesIngestService();
		const zip = new JSZip();
		zip.file("index.htm", '<html lang="en"><body><p>no table</p></body></html>');

		const archive = await zip.generateAsync({ type: "nodebuffer" });
		const result = await service.processUpload(archive);

		expect(result).to.deep.equal({ message: "No building table found in index.htm" });
	});

	it("returns a failure message when index.htm cannot be parsed as valid HTML", async () => {
		const service = await makeFacilitiesIngestService();
		const zip = new JSZip();
		zip.file("index.htm", '<html lang="en"><body><a href="broken></body></html>');

		const archive = await zip.generateAsync({ type: "nodebuffer" });
		const result = await service.processUpload(archive);

		expect(result).to.deep.equal({ message: "index.htm could not be parsed" });
	});

	it("returns zero stats when index.htm has a views-table but no valid building rows", async () => {
		const service = await makeFacilitiesIngestService();
		const zip = new JSZip();
		const roomHref = "/rooms/101";
		const infoHref = "http://example.com/room";
		zip.file(
			"index.htm",
			`
				<html lang="en">
				<body>
					<table class="views-table">
						<tr>
							<td class="views-field-field-room-number"><a href="${roomHref}">101</a></td>
							<td class="views-field-field-room-capacity">120</td>
							<td class="views-field-field-room-furniture">Fixed Tables/Fixed Chairs</td>
							<td class="views-field-field-room-type">Tiered Large Group</td>
							<td class="views-field-nothing"><a href="${infoHref}">More info</a></td>
						</tr>
					</table>
				</body>
			</html>
			`
		);

		const archive = await zip.generateAsync({ type: "nodebuffer" });
		const result = await service.processUpload(archive);

		expect(result).to.deep.equal({
			stats: {
				buildings_added: 0,
				buildings_modified: 0,
				rooms_added: 0,
				rooms_modified: 0,
			},
		});
	});
});
