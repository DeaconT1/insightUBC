import * as fs from "fs/promises";
import path from "path";
import type { UploadJob } from "./schema";

type UploadDb = Record<string, UploadJob>;

export class DiskStore {
	private readonly uploadsPath: string;
	private db: UploadDb = {};
	private initialized = false;

	public constructor(private readonly datadir: string) {
		this.uploadsPath = path.join(datadir, "uploads.json");
	}

	/**
	 * 必须在使用前调用一次（例如 App.ts 里 await store.init()）
	 */
	public async init(): Promise<void> {
		if (this.initialized) return;

		await fs.mkdir(this.datadir, { recursive: true });

		try {
			const raw = await fs.readFile(this.uploadsPath, "utf8");
			this.db = raw.trim() ? (JSON.parse(raw) as UploadDb) : {};
		} catch (err: unknown) {
			// 文件不存在：视为首次启动
			const e = err as { code?: string };
			if (e.code === "ENOENT") {
				this.db = {};
			} else {
				throw err;
			}
		}

		this.initialized = true;
	}

	private ensureInitialized(): void {
		if (!this.initialized) {
			throw new Error("DiskStore not initialized. Call await store.init() before use.");
		}
	}

	public getUpload(id: string): UploadJob | undefined {
		this.ensureInitialized();
		return this.db[id];
	}

	public async putUpload(job: UploadJob): Promise<void> {
		this.ensureInitialized();
		this.db[job.id] = job;
		await this.flush();
	}

	private async flush(): Promise<void> {
		await fs.writeFile(this.uploadsPath, JSON.stringify(this.db, null, 2), "utf8");
	}
}
