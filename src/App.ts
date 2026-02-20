// src/App.ts
import * as fs from "fs/promises";
import express = require("express");
import cors = require("cors");
import { StatusCodes } from "http-status-codes";

import { DiskStore } from "./storage/DiskStore";
import { DatasetService } from "./services/DatasetService";
import { datasetsRouter } from "./routes/datasets";
import { HttpError } from "./util/errors";

import { searchRouter } from "./routes/search";
import { SearchService } from "./services/SearchService";

import { EmptyCourseService } from "./services/CourseService";
import { coursesRouter } from "./routes/courses";

import { EmptySectionService } from "./services/SectionService";
import { sectionsRouter } from "./routes/sections";

/**
 * Express application.
 */
export type Application = ReturnType<typeof express>;

export type AppConfig = {
	readonly datadir: string;
};

export async function createApp(config: AppConfig): Promise<Application> {
	const app = express();
	const { datadir } = config;

	await fs.mkdir(datadir, { recursive: true });

	// static + parsing middleware
	app.use(express.static("frontend/public"));
	app.use(express.json());
	app.use(express.raw({ type: "application/*", limit: "10mb" }));
	app.use(cors());

	app.get("/api", (_req: express.Request, res: express.Response) => {
		res.send("App is running!");
	});

	// ===== datasets wiring =====
	const store = new DiskStore(datadir);
	await store.init();

	const datasetService = new DatasetService(store);
	app.use("/api/v1/datasets", datasetsRouter(datasetService));
	// ===========================

	// ===== search wiring =====
	const searchService = new SearchService(() => {
		// TODO: flatten stored courses + sections into course_offerings rows
		return [];
	});
	app.use("/api/v1/search", searchRouter(searchService));
	// =========================

	// ===== courses + sections wiring =====
	const sectionService = new EmptySectionService();
	const courseService = new EmptyCourseService(sectionService);

	app.use("/api/v1/courses", coursesRouter(courseService));
	app.use("/api/v1/courses/:course/sections", sectionsRouter(courseService, sectionService));
	// ================================

	// ===== single error middleware (must be LAST) =====
	app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
		if (err instanceof HttpError) {
			res.status(err.status).json(err.body);
			return;
		}
		res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: "Internal server error" });
	});
	// ================================================

	return app;
}
