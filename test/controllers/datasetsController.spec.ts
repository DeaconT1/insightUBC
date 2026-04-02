import { expect } from "chai";
import { StatusCodes } from "http-status-codes";
import type { Request, Response } from "express";

import type { CreateUploadResponse } from "../../src/services/DatasetService";
import type { DatasetKind, UploadJob } from "../../src/storage/schema";
import { HttpError } from "../../src/util/errors";

const { createDatasetsController } =
	require("../../src/controllers/datasetsController") as typeof import("../../src/controllers/datasetsController");

type ResponseDouble = Response & {
	statusCode?: number;
	jsonBody?: unknown;
};

type DatasetUploadsServiceStub = {
	createUpload: (kind: DatasetKind, archive: Buffer) => Promise<CreateUploadResponse>;
	getUpload: (id: string) => Promise<UploadJob | undefined>;
};

function createServiceStub(overrides: Partial<DatasetUploadsServiceStub> = {}): DatasetUploadsServiceStub {
	const unimplemented = async (): Promise<never> => {
		throw new Error("Unexpected service call");
	};

	return {
		createUpload: overrides.createUpload ?? unimplemented,
		getUpload: overrides.getUpload ?? unimplemented,
	};
}

function createRequestDouble(input: Partial<Request> & { file?: unknown } = {}): Request {
	return {
		params: {},
		query: {},
		body: {},
		...input,
	} as Request;
}

function createResponseDouble(): ResponseDouble {
	const response = {} as ResponseDouble;

	response.status = (code: number): Response => {
		response.statusCode = code;
		return response;
	};

	response.json = (body: unknown): Response => {
		response.jsonBody = body;
		return response;
	};

	return response;
}

async function expectHttpError(action: Promise<unknown>, status: number, body: Record<string, unknown>): Promise<void> {
	try {
		await action;
		throw new Error("Expected action to throw an HttpError");
	} catch (error) {
		expect(error).to.be.instanceOf(HttpError);
		const httpError = error as HttpError;
		expect(httpError.status).to.equal(status);
		expect(httpError.body).to.deep.equal(body);
	}
}

describe("DatasetsController", () => {
	it("accepts a valid upload and returns the 202 response shape", async () => {
		const archive = Buffer.from("zip-bytes");
		let receivedKind: DatasetKind | undefined;
		let receivedArchive: Buffer | undefined;
		const service = createServiceStub({
			createUpload: async (kind, uploadArchive) => {
				receivedKind = kind;
				receivedArchive = uploadArchive;
				return {
					id: "upload_123abc",
					status: "processing",
					kind,
					message: "Dataset accepted for processing",
				};
			},
		});
		const controller = createDatasetsController(service, {
			allowedKinds: ["course_offerings", "facilities"],
		});
		const request = createRequestDouble({
			body: { kind: "facilities" },
			file: { buffer: archive } as any,
		});
		const response = createResponseDouble();

		await controller.postDataset(request, response);

		expect(receivedKind).to.equal("facilities");
		expect(receivedArchive).to.equal(archive);
		expect(response.statusCode).to.equal(StatusCodes.ACCEPTED);
		expect(response.jsonBody).to.deep.equal({
			id: "upload_123abc",
			status: "processing",
			kind: "facilities",
			message: "Dataset accepted for processing",
		});
	});

	it("rejects invalid uploads before calling the service", async () => {
		let createCalls = 0;
		const service = createServiceStub({
			createUpload: async () => {
				createCalls += 1;
				throw new Error("should not be called");
			},
		});
		const controller = createDatasetsController(service, {
			allowedKinds: ["course_offerings"],
		});
		const request = createRequestDouble({
			body: { kind: "facilities" },
		});

		const invalidRequest = controller.postDataset(request, createResponseDouble());
		await expectHttpError(invalidRequest, StatusCodes.UNPROCESSABLE_ENTITY, {
			error: "Validation failed",
			fields: {
				kind: "expected to be course_offerings",
				archive: "required but missing",
			},
		});
		expect(createCalls).to.equal(0);
	});

	it("returns dataset details with course-offerings stats filtered to the public shape", async () => {
		const service = createServiceStub({
			getUpload: async () => ({
				id: "upload_course",
				status: "completed",
				kind: "course_offerings",
				stats: {
					files_total: 4,
					files_processed: 3,
					files_skipped: 1,
					courses_seen: 20,
					courses_added: 10,
					courses_modified: 2,
					sections_seen: 40,
					sections_added: 30,
					sections_modified: 3,
				},
				message: "Dataset processing complete",
				createdAt: 1,
				updatedAt: 2,
			}),
		});
		const controller = createDatasetsController(service, {
			allowedKinds: ["course_offerings", "facilities"],
		});
		const request = createRequestDouble({
			params: { id: "upload_course" },
		});
		const response = createResponseDouble();

		await controller.getDataset(request, response);

		expect(response.statusCode).to.equal(StatusCodes.OK);
		expect(response.jsonBody).to.deep.equal({
			id: "upload_course",
			status: "completed",
			kind: "course_offerings",
			message: "Dataset processing complete",
			stats: {
				files_total: 4,
				files_processed: 3,
				files_skipped: 1,
				courses_seen: 20,
				courses_added: 10,
				courses_modified: 2,
				sections_seen: 40,
				sections_added: 30,
				sections_modified: 3,
			},
		});
	});

	it("returns dataset details with facilities stats filtered to the public shape", async () => {
		const service = createServiceStub({
			getUpload: async () => ({
				id: "upload_facilities",
				status: "completed",
				kind: "facilities",
				stats: {
					buildings_added: 74,
					buildings_modified: 0,
					rooms_added: 364,
					rooms_modified: 0,
				},
				message: "Dataset processing complete",
				createdAt: 1,
				updatedAt: 2,
			}),
		});
		const controller = createDatasetsController(service, {
			allowedKinds: ["course_offerings", "facilities"],
		});
		const request = createRequestDouble({
			params: { id: "upload_facilities" },
		});
		const response = createResponseDouble();

		await controller.getDataset(request, response);

		expect(response.statusCode).to.equal(StatusCodes.OK);
		expect(response.jsonBody).to.deep.equal({
			id: "upload_facilities",
			status: "completed",
			kind: "facilities",
			message: "Dataset processing complete",
			stats: {
				buildings_added: 74,
				buildings_modified: 0,
				rooms_added: 364,
				rooms_modified: 0,
			},
		});
	});

	it("returns a 404 when the requested upload does not exist", async () => {
		const service = createServiceStub({
			getUpload: async () => undefined,
		});
		const controller = createDatasetsController(service, {
			allowedKinds: ["course_offerings", "facilities"],
		});
		const request = createRequestDouble({
			params: { id: "upload_missing" },
		});

		await expectHttpError(controller.getDataset(request, createResponseDouble()), StatusCodes.NOT_FOUND, {
			error: "Not found",
			message: "no dataset with id 'upload_missing'",
		});
	});
});
