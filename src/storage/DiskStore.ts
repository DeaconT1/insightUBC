import fs from "fs";
import path from "path";
import { UploadJob } from "./schema";

type UploadDb = Record<string, UploadJob>;

export class DiskStore {
	private readonly uploadsPath: string;
	private db: UploadDb = {};

	public constructor(private readonly datadir: string) {
		this.uploadsPath = path.join(datadir, "uploads.json");

		if (!fs.existsSync(datadir)) {
			fs.mkdirSync(datadir, { recursive: true });
		}

		this.load();
	}

	public getUpload(id: string): UploadJob | undefined {
		return this.db[id];
	}

	public putUpload(job: UploadJob): void {
		this.db[job.id] = job;
		this.flush();
	}

	private load(): void {
		if (!fs.existsSync(this.uploadsPath)) {
			this.db = {};
			return;
		}

		const raw = fs.readFileSync(this.uploadsPath, "utf8");
		this.db = raw.trim() ? (JSON.parse(raw) as UploadDb) : {};
	}

	private flush(): void {
		fs.writeFileSync(this.uploadsPath, JSON.stringify(this.db, null, 2), "utf8");
	}
}
