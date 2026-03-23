// src/App.ts
import * as fs from "fs/promises";
import path from "path";
import express = require("express");
import cors = require("cors");
import { StatusCodes } from "http-status-codes";

import { DiskStore } from "./storage/DiskStore";
import { DatasetService } from "./services/DatasetService";
import { datasetsRouter } from "./routes/datasets";
import { HttpError } from "./util/errors";

import { searchRouter } from "./routes/search";
import { SearchService } from "./services/SearchService";

import { EmptyCourseService, type Course, type CourseService } from "./services/CourseService";
import { coursesRouter } from "./routes/courses";
import { buildingsRouter } from "./routes/buildings";
import { EmptyBuildingService, type BuildingService } from "./services/BuildingService";

import { EmptySectionService, type SectionService } from "./services/SectionService";
import { sectionsRouter } from "./routes/sections";
import type { CourseOfferingRow, StoredSectionsByCourse } from "./storage/schema";

function collectFacilitiesRows(store: DiskStore): Array<Record<string, unknown>> {
	const buildings = new Map(store.getAllBuildings().map((building) => [building.id, building]));
	const rows: Array<Record<string, unknown>> = [];

	for (const rooms of Object.values(store.getAllRoomsByBuilding())) {
		for (const room of rooms) {
			const building = buildings.get(room.building);
			if (!building) continue;
			rows.push({
				lat: building.lat,
				lon: building.lon,
				seats: room.seats,
				name: building.name,
				building: building.id,
				address: building.address,
				number: room.number,
				type: room.type,
				furniture: room.furniture,
				href: room.href,
			});
		}
	}

	return rows;
}

export type Application = ReturnType<typeof express>;

export type AppConfig = {
	readonly datadir: string;
};

type Runtime = {
	store: DiskStore;
	courseService: CourseService;
	sectionService: SectionService;
	buildingService: BuildingService;
	syncStoreAndOfferings: () => Promise<void>;
	syncBuildingsAndRooms: () => Promise<void>;
};

async function collectResources(
	courseService: CourseService,
	sectionService: SectionService
): Promise<{
	courses: Course[];
	sectionsByCourse: StoredSectionsByCourse;
	offerings: CourseOfferingRow[];
}> {
	const { items: courses } = await courseService.listCourses(Number.MAX_SAFE_INTEGER, 0);
	const sectionsByCourse: StoredSectionsByCourse = {};
	const offerings: CourseOfferingRow[] = [];

	const sectionResults = await Promise.all(
		courses.map(async (course) => sectionService.listSections(course.id, Number.MAX_SAFE_INTEGER, 0))
	);
	for (let i = 0; i < courses.length; i++) {
		const course = courses[i];
		const sections = sectionResults[i].items;
		sectionsByCourse[course.id] = sections.map((s) => ({ ...s }));

		for (const section of sections) {
			offerings.push({
				dept: course.dept,
				code: course.code,
				title: course.title,
				instructor: section.instructor,
				year: section.year,
				avg: section.avg,
				pass: section.pass,
				fail: section.fail,
				audit: section.audit,
			});
		}
	}

	return { courses: courses.map((c) => ({ ...c })), sectionsByCourse, offerings };
}

async function hydrateResources(
	courseService: CourseService,
	sectionService: SectionService,
	courses: Course[],
	sectionsByCourse: StoredSectionsByCourse
): Promise<void> {
	await Promise.all(
		courses.map(async (c) => courseService.upsertCourse(c.id, { title: c.title, dept: c.dept, code: c.code }))
	);

	const sectionTasks = Object.entries(sectionsByCourse).flatMap(([courseId, sections]) =>
		sections.map(async (s) =>
			sectionService.upsertSection(courseId, s.id, {
				instructor: s.instructor,
				year: s.year,
				avg: s.avg,
				pass: s.pass,
				fail: s.fail,
				audit: s.audit,
			})
		)
	);
	await Promise.all(sectionTasks);
}

function registerBaseMiddleware(app: Application, staticRoot: string): void {
	app.use(express.static(staticRoot));
	app.use(express.json());
	app.use(express.raw({ type: "application/*", limit: "10mb" }));
	app.use(cors());

	app.get("/api", (_req: express.Request, res: express.Response) => {
		res.send("App is running!");
	});
}

function registerErrorMiddleware(app: Application): void {
	app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
		if (err instanceof HttpError) {
			res.status(err.status).json(err.body);
			return;
		}
		res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: "Internal server error" });
	});
}

function wireRoutes(app: Application, runtime: Runtime): void {
	const { store, courseService, sectionService, buildingService, syncStoreAndOfferings, syncBuildingsAndRooms } =
		runtime;

	const datasetService = new DatasetService(store, courseService, sectionService, buildingService);
	app.use("/api/v1/datasets", datasetsRouter(datasetService, { allowedKinds: ["course_offerings"] }));
	app.use("/api/v2/datasets", datasetsRouter(datasetService, { allowedKinds: ["course_offerings", "facilities"] }));

	const searchService = new SearchService((kind) =>
		kind === "course_offerings" ? store.getAllOfferings() : collectFacilitiesRows(store)
	);
	app.use("/api/v1/search", searchRouter(searchService, { allowedKinds: ["course_offerings"] }));
	app.use("/api/v2/search", searchRouter(searchService, { allowedKinds: ["course_offerings", "facilities"] }));

	app.use("/api/v1/courses", coursesRouter(courseService, syncStoreAndOfferings));
	app.use("/api/v1/courses/:course/sections", sectionsRouter(courseService, sectionService, syncStoreAndOfferings));
	app.use("/api/v2/buildings", buildingsRouter(buildingService, syncBuildingsAndRooms));
}

async function buildRuntime(datadir: string): Promise<Runtime> {
	const store = new DiskStore(datadir);
	await store.init();

	const sectionService = new EmptySectionService();
	const courseService = new EmptyCourseService(sectionService);
	const buildingService = new EmptyBuildingService(store.getAllBuildings(), store.getAllRoomsByBuilding());
	await hydrateResources(courseService, sectionService, store.getAllCourses(), store.getAllSectionsByCourse());

	let syncChain: Promise<void> = Promise.resolve();
	const syncStoreAndOfferings = async (): Promise<void> => {
		syncChain = syncChain
			.catch(() => {
				// Keep the chain alive after a failed persistence attempt.
			})
			.then(async () => {
				const { courses, sectionsByCourse, offerings } = await collectResources(courseService, sectionService);
				await store.replaceAllCourses(courses);
				await store.replaceAllSectionsByCourse(sectionsByCourse);
				await store.replaceAllOfferings(offerings);
			});
		await syncChain;
	};

	let facilitiesSyncChain: Promise<void> = Promise.resolve();
	const syncBuildingsAndRooms = async (): Promise<void> => {
		facilitiesSyncChain = facilitiesSyncChain
			.catch(() => {
				// Keep the chain alive after a failed persistence attempt.
			})
			.then(async () => {
				await store.replaceAllBuildings(await buildingService.getAllBuildings());
				await store.replaceAllRoomsByBuilding(await buildingService.getAllRoomsByBuilding());
			});
		await facilitiesSyncChain;
	};

	await syncStoreAndOfferings();
	await syncBuildingsAndRooms();
	return { store, courseService, sectionService, buildingService, syncStoreAndOfferings, syncBuildingsAndRooms };
}

export async function createApp(config: AppConfig): Promise<Application> {
	const app = express();
	const { datadir } = config;
	await fs.mkdir(datadir, { recursive: true });
	const frontendDist = path.resolve("frontend/dist");
	const frontendPublic = path.resolve("frontend/public");
	let staticRoot = frontendPublic;
	try {
		const distStats = await fs.stat(frontendDist);
		if (distStats.isDirectory()) {
			staticRoot = frontendDist;
		}
	} catch {
		staticRoot = frontendPublic;
	}
	registerBaseMiddleware(app, staticRoot);
	const runtime = await buildRuntime(datadir);
	wireRoutes(app, runtime);
	registerErrorMiddleware(app);
	return app;
}
