import { expect } from "chai";

import { validateCoursePayload } from "../../src/domain/validators";

describe("validateCoursePayload", () => {
	it("accepts empty strings because spec only requires string type", () => {
		const result = validateCoursePayload({
			title: "",
			dept: "",
			code: "",
		});

		expect(result).to.deep.equal({
			ok: true,
			value: {
				title: "",
				dept: "",
				code: "",
			},
		});
	});

	it("returns field errors for missing and non-string values", () => {
		const result = validateCoursePayload({
			title: "Intro",
			code: 310,
		});

		expect(result).to.deep.equal({
			ok: false,
			fields: {
				dept: "required but missing",
				code: "expected a string",
			},
		});
	});
});
