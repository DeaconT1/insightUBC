import { expect } from "chai";

import { validateRoomPayload } from "../../src/domain/buildings/validate";

describe("validateRoomPayload", () => {
	it("returns comprehensive field errors", () => {
		const result = validateRoomPayload(
			{
				building: "ANGU",
				number: 101,
				furniture: "Movable Tables/Chairs",
				href: "http://example.com/room",
				seats: -1,
			},
			"DMP"
		);

		expect(result).to.deep.equal({
			ok: false,
			fields: {
				building: "must match parent building in path",
				number: "expected a string",
				type: "required but missing",
				seats: "expected a number >= 0",
			},
		});
	});

	it("accepts a valid room payload", () => {
		const result = validateRoomPayload(
			{
				building: "DMP",
				number: "101",
				type: "Open Design General Purpose",
				furniture: "Classroom-Movable Tables & Chairs",
				href: "http://students.ubc.ca/campus/discover/buildings-and-classrooms/room/DMP-101",
				seats: 40,
			},
			"DMP"
		);

		expect(result).to.deep.equal({
			ok: true,
			value: {
				building: "DMP",
				number: "101",
				type: "Open Design General Purpose",
				furniture: "Classroom-Movable Tables & Chairs",
				href: "http://students.ubc.ca/campus/discover/buildings-and-classrooms/room/DMP-101",
				seats: 40,
			},
		});
	});
});
