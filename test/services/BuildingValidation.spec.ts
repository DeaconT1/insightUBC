import { expect } from "chai";

import { validateBuildingPayload } from "../../src/domain/buildings/validate";

describe("validateBuildingPayload", () => {
	it("returns required/missing and expected type errors", () => {
		const result = validateBuildingPayload({
			address: "6245 Agronomy Road V6T 1Z4",
			lat: "49.26125",
		});

		expect(result).to.deep.equal({
			ok: false,
			fields: {
				name: "required but missing",
				lat: "expected a number",
				lon: "required but missing",
			},
		});
	});

	it("accepts valid building payload", () => {
		const result = validateBuildingPayload({
			name: "Hugh Dempster Pavilion",
			address: "6245 Agronomy Road V6T 1Z4",
			lat: 49.26125,
			lon: -123.24807,
		});

		expect(result).to.deep.equal({
			ok: true,
			value: {
				name: "Hugh Dempster Pavilion",
				address: "6245 Agronomy Road V6T 1Z4",
				lat: 49.26125,
				lon: -123.24807,
			},
		});
	});
});
