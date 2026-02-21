// src/routes/sections.ts
import { Router, type Request, type Response } from "express";
import { StatusCodes } from "http-status-codes";

import { asyncHandler } from "../util/async";
import { HttpError } from "../util/errors";
import { parsePagination } from "../util/pagination";
import type { CourseService } from "../services/CourseService";
import type { Section, SectionService } from "../services/SectionService";
import { validateSectionPayload } from "../domain/sections/validate";

type SectionDTO = {
	id: string;
	instructor: string;
	year: number;
	avg: number;
	pass: number;
	fail: number;
	audit: number;
	links: {
		self: string;
		course: string;
	};
};

type DeletedSectionDTO = {
	id: string;
	instructor: string;
	year: number;
	avg: number;
	pass: number;
	fail: number;
	audit: number;
};

const NOT_FOUND_ERROR = "Not found";
const NOOP_ASYNC = async (): Promise<void> => {};

function toSectionDTO(courseId: string, s: Section): SectionDTO {
	return {
		id: s.id,
		instructor: s.instructor,
		year: s.year,
		avg: s.avg,
		pass: s.pass,
		fail: s.fail,
		audit: s.audit,
		links: {
			self: `/api/v1/courses/${courseId}/sections/${s.id}`,
			course: `/api/v1/courses/${courseId}`,
		},
	};
}

async function ensureCourseExists(courseService: CourseService, courseId: string): Promise<void> {
	const c = await courseService.getCourse(courseId);
	if (!c) {
		throw new HttpError(StatusCodes.NOT_FOUND, {
			error: NOT_FOUND_ERROR,
			message: `no course with id '${courseId}'`,
		});
	}
}

function registerGetSections(router: Router, courseService: CourseService, sectionService: SectionService): void {
	router.get(
		"/",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const courseId = String(req.params.course);

			await ensureCourseExists(courseService, courseId);

			const { limit, offset } = parsePagination(req.query);
			const { items, total } = await sectionService.listSections(courseId, limit, offset);

			res.status(StatusCodes.OK).json({
				items: items.map((s) => toSectionDTO(courseId, s)),
				total,
				limit,
				offset,
			});
		})
	);
}

function registerGetSection(router: Router, courseService: CourseService, sectionService: SectionService): void {
	router.get(
		"/:section",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const courseId = String(req.params.course);
			const sectionId = String(req.params.section);

			await ensureCourseExists(courseService, courseId);

			const s = await sectionService.getSection(courseId, sectionId);
			if (!s) {
				throw new HttpError(StatusCodes.NOT_FOUND, {
					error: NOT_FOUND_ERROR,
					message: `no section with id '${sectionId}'`,
				});
			}

			res.status(StatusCodes.OK).json(toSectionDTO(courseId, s));
		})
	);
}

function registerPutSection(
	router: Router,
	courseService: CourseService,
	sectionService: SectionService,
	onChanged: () => Promise<void>
): void {
	router.put(
		"/:section",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const courseId = String(req.params.course);
			const sectionId = String(req.params.section);

			await ensureCourseExists(courseService, courseId);

			const vr = validateSectionPayload(req.body);
			if (!vr.ok) {
				throw new HttpError(StatusCodes.UNPROCESSABLE_ENTITY, {
					error: "Validation failed",
					fields: vr.fields,
				});
			}

			const { created, section } = await sectionService.upsertSection(courseId, sectionId, vr.value);
			await onChanged();

			if (!created) {
				res.status(StatusCodes.NO_CONTENT).send("");
				return;
			}

			res.status(StatusCodes.CREATED).json(toSectionDTO(courseId, section));
		})
	);
}

function registerDeleteSection(
	router: Router,
	courseService: CourseService,
	sectionService: SectionService,
	onChanged: () => Promise<void>
): void {
	router.delete(
		"/:section",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const courseId = String(req.params.course);
			const sectionId = String(req.params.section);

			await ensureCourseExists(courseService, courseId);

			const removed = await sectionService.deleteSection(courseId, sectionId);
			if (!removed) {
				throw new HttpError(StatusCodes.NOT_FOUND, {
					error: NOT_FOUND_ERROR,
					message: `no section with id '${sectionId}'`,
				});
			}
			await onChanged();

			// ✅ 对齐满分风格：返回被删 section 的字段（不带 links）
			const body: DeletedSectionDTO = {
				id: removed.id,
				instructor: removed.instructor,
				year: removed.year,
				avg: removed.avg,
				pass: removed.pass,
				fail: removed.fail,
				audit: removed.audit,
			};

			res.status(StatusCodes.OK).json(body);
		})
	);
}

export function sectionsRouter(
	courseService: CourseService,
	sectionService: SectionService,
	onChanged: () => Promise<void> = NOOP_ASYNC
): Router {
	const router = Router({ mergeParams: true });

	registerGetSections(router, courseService, sectionService);
	registerGetSection(router, courseService, sectionService);
	registerPutSection(router, courseService, sectionService, onChanged);
	registerDeleteSection(router, courseService, sectionService, onChanged);

	return router;
}
