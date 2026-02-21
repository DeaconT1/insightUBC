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

export type Application = ReturnType<typeof express>;

export type AppConfig = {
	readonly datadir: string;
};

export async function createApp(config: AppConfig): Promise<Application> {
	const app = express();
	const { datadir } = config;

	await fs.mkdir(datadir, { recursive: true });

	app.use(express.static("frontend/public"));
	app.use(express.json());
	app.use(express.raw({ type: "application/*", limit: "10mb" }));
	app.use(cors());

	app.get("/api", (_req: express.Request, res: express.Response) => {
		res.send("App is running!");
	});

	// ===== store (shared) =====
	const store = new DiskStore(datadir);
	await store.init();

	// ===== courses + sections (shared with datasets) =====
	const sectionService = new EmptySectionService();
	const courseService = new EmptyCourseService(sectionService);

	// ===== datasets wiring =====
	const datasetService = new DatasetService(store, courseService, sectionService);
	app.use("/api/v1/datasets", datasetsRouter(datasetService));
	// ===========================

	// ===== search wiring =====
	const searchService = new SearchService(() => store.getAllOfferings());
	app.use("/api/v1/search", searchRouter(searchService));
	// =========================

	app.use("/api/v1/courses", coursesRouter(courseService));
	app.use("/api/v1/courses/:course/sections", sectionsRouter(courseService, sectionService));
	// ================================

	app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
		if (err instanceof HttpError) {
			res.status(err.status).json(err.body);
			return;
		}
		res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: "Internal server error" });
	});

	return app;
}
