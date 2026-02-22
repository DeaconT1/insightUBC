// src/routes/courses.ts
import { Router, type Request, type Response } from "express";
import { StatusCodes } from "http-status-codes";

import { asyncHandler } from "../util/async";
import { HttpError } from "../util/errors";
import { parsePagination } from "../util/pagination";
import { validateCoursePayload } from "../domain/validators";
import type { Course, CourseService } from "../services/CourseService";

type CourseDTO = {
	id: string;
	title: string;
	dept: string;
	code: string;
	links: {
		self: string;
		sections: string;
	};
};

const NOT_FOUND_ERROR = "Not found";
const NOOP_ASYNC = async (): Promise<void> => {};

function toCourseDTO(c: Course): CourseDTO {
	return {
		id: c.id,
		title: c.title,
		dept: c.dept,
		code: c.code,
		links: {
			self: `/api/v1/courses/${c.id}`,
			sections: `/api/v1/courses/${c.id}/sections`,
		},
	};
}

function registerGetCourses(router: Router, courseService: CourseService): void {
	router.get(
		"/",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const { limit, offset } = parsePagination(req.query);
			const { items, total } = await courseService.listCourses(limit, offset);

			res.status(StatusCodes.OK).json({
				items: items.map(toCourseDTO),
				total,
				limit,
				offset,
			});
		})
	);
}

function registerGetCourse(router: Router, courseService: CourseService): void {
	router.get(
		"/:course",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const id = String(req.params.course);

			const found = await courseService.getCourse(id);
			if (!found) {
				throw new HttpError(StatusCodes.NOT_FOUND, {
					error: NOT_FOUND_ERROR,
					message: `no course with id '${id}'`,
				});
			}

			res.status(StatusCodes.OK).json(toCourseDTO(found));
		})
	);
}

function registerPutCourse(router: Router, courseService: CourseService, onChanged: () => Promise<void>): void {
	router.put(
		"/:course",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const id = String(req.params.course);

			const vr = validateCoursePayload(req.body);
			if (!vr.ok) {
				throw new HttpError(StatusCodes.UNPROCESSABLE_ENTITY, {
					error: "Validation failed",
					fields: vr.fields,
				});
			}

			const { created, course } = await courseService.upsertCourse(id, vr.value);
			await onChanged();

			if (!created) {
				res.status(StatusCodes.NO_CONTENT).send("");
				return;
			}

			res.status(StatusCodes.CREATED).json(toCourseDTO(course));
		})
	);
}

function registerDeleteCourse(router: Router, courseService: CourseService, onChanged: () => Promise<void>): void {
	router.delete(
		"/:course",
		asyncHandler(async (req: Request, res: Response): Promise<void> => {
			const id = String(req.params.course);

			const removed = await courseService.deleteCourse(id);
			if (!removed) {
				throw new HttpError(StatusCodes.NOT_FOUND, {
					error: NOT_FOUND_ERROR,
					message: `no course with id '${id}'`,
				});
			}
			await onChanged();

			res.status(StatusCodes.OK).json({
				id: removed.id,
				title: removed.title,
				dept: removed.dept,
				code: removed.code,
				sections: removed.deletedSections,
			});
		})
	);
}

export function coursesRouter(courseService: CourseService, onChanged: () => Promise<void> = NOOP_ASYNC): Router {
	const router = Router();

	registerGetCourses(router, courseService);
	registerGetCourse(router, courseService);
	registerPutCourse(router, courseService, onChanged);
	registerDeleteCourse(router, courseService, onChanged);

	return router;
}
