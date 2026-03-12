import http from "http";

const GEOLOCATION_BASE_URL = "http://cs310.students.cs.ubc.ca:11316/api/v1";
const TEAM_NUMBER = process.cwd().match(/project_team(\d+)/)?.[1] ?? "060";
const GEOLOCATION_TIMEOUT_MS = 15000;
const GEOLOCATION_MAX_TRANSPORT_RETRIES = 2;
const HTTP_OK = 200;

function readFiniteNumber(x: unknown): number | null {
	return typeof x === "number" && Number.isFinite(x) ? x : null;
}

function parseGeolocationPayload(rawData: string): { lat: number; lon: number } | null {
	try {
		const payload = JSON.parse(rawData);
		if (typeof payload === "object" && payload !== null && "error" in payload) return null;
		const lat = readFiniteNumber((payload as { lat?: unknown }).lat);
		const lon = readFiniteNumber((payload as { lon?: unknown }).lon);
		return lat === null || lon === null ? null : { lat, lon };
	} catch {
		return null;
	}
}

type GeolocationRequestResult =
	| { kind: "ok"; rawData: string }
	| { kind: "http_failure" }
	| { kind: "transport_failure" };

async function requestGeolocation(url: string): Promise<GeolocationRequestResult> {
	return await new Promise((resolve) => {
		const req = http.get(url, (res) => {
			if (res.statusCode !== HTTP_OK) {
				resolve({ kind: "http_failure" });
				return;
			}

			res.setEncoding("utf8");
			let rawData = "";
			res.on("data", (chunk) => {
				rawData += chunk;
			});
			res.on("end", () => resolve({ kind: "ok", rawData }));
		});
		req.setTimeout(GEOLOCATION_TIMEOUT_MS, () => {
			req.destroy();
			resolve({ kind: "transport_failure" });
		});
		req.on("error", () => resolve({ kind: "transport_failure" }));
	});
}

export async function geolocateAddress(address: string): Promise<{ lat: number; lon: number } | null> {
	const url = `${GEOLOCATION_BASE_URL}/project_team${TEAM_NUMBER}/${encodeURIComponent(address)}`;
	const attemptRequest = async (attempt: number): Promise<{ lat: number; lon: number } | null> => {
		const result = await requestGeolocation(url);
		if (result.kind === "ok") {
			return parseGeolocationPayload(result.rawData);
		}
		if (result.kind === "http_failure") {
			return null;
		}
		return attempt >= GEOLOCATION_MAX_TRANSPORT_RETRIES ? null : attemptRequest(attempt + 1);
	};

	return attemptRequest(0);
}

export async function mapWithConcurrency<T, R>(
	items: T[],
	concurrency: number,
	worker: (item: T) => Promise<R>
): Promise<R[]> {
	const results: R[] = new Array(items.length);
	let nextIndex = 0;

	const runWorker = async (): Promise<void> => {
		const currentIndex = nextIndex;
		nextIndex += 1;
		if (currentIndex >= items.length) return;
		results[currentIndex] = await worker(items[currentIndex]);
		await runWorker();
	};

	const workerCount = Math.min(Math.max(concurrency, 1), items.length);
	await Promise.all(Array.from({ length: workerCount }, async () => runWorker()));
	return results;
}
