import JSZip from "jszip";

export type DatasetFatalMessage =
	| "Data is not in a valid zip format"
	| "Missing root courses directory"
	| "Missing index.htm file"
	| "index.htm could not be parsed"
	| "No building table found in index.htm";

export type ZipLoadResult = { ok: true; zip: JSZip } | { ok: false; message: "Data is not in a valid zip format" };

export async function tryLoadZip(archive: Buffer): Promise<ZipLoadResult> {
	try {
		return { ok: true, zip: await JSZip.loadAsync(archive) };
	} catch {
		return { ok: false, message: "Data is not in a valid zip format" };
	}
}

export function hasRootCoursesDirectory(zip: JSZip): boolean {
	return Object.keys(zip.files).some((relativePath) => relativePath.startsWith("courses/"));
}
