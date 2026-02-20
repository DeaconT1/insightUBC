// src/domain/datasets/validate.ts
import zlib from "zlib";

export type DatasetFatalMessage = "Data is not in a valid zip format" | "Missing root courses directory";

export type ZipValidateResult = { ok: true; zip: ZipReader } | { ok: false; message: DatasetFatalMessage };

/**
 * 轻量 ZIP 读取器：只依赖 Central Directory，支持：
 * - 列出 entries
 * - 按名字读取文件内容（支持 method=0 store, method=8 deflate）
 */
export class ZipReader {
	private readonly index: Map<string, ZipEntry>;

	public constructor(
		private readonly buf: Buffer,
		entries: ZipEntry[]
	) {
		this.index = new Map(entries.map((e) => [e.fileName, e]));
	}

	public listEntryNames(): string[] {
		return [...this.index.keys()];
	}

	public hasPathPrefix(prefix: string): boolean {
		for (const name of this.index.keys()) {
			if (name === prefix || name.startsWith(prefix)) return true;
		}
		return false;
	}

	public hasFile(fileName: string): boolean {
		return this.index.has(fileName);
	}

	public readFile(fileName: string): Buffer {
		const entry = this.index.get(fileName);
		if (!entry) {
			throw new Error(`zip entry not found: ${fileName}`);
		}
		if (entry.isDirectory) {
			throw new Error(`zip entry is a directory: ${fileName}`);
		}

		// 读 local header → data
		const localHeaderOffset = entry.localHeaderOffset;
		const sig = this.buf.readUInt32LE(localHeaderOffset);
		if (sig !== SIG_LOCAL_FILE_HEADER) {
			throw new Error(`invalid local header signature for ${fileName}`);
		}

		const fileNameLen = this.buf.readUInt16LE(localHeaderOffset + OFF_LH_FILENAME_LEN);
		const extraLen = this.buf.readUInt16LE(localHeaderOffset + OFF_LH_EXTRA_LEN);

		const dataStart = localHeaderOffset + LOCAL_HEADER_FIXED_LEN + fileNameLen + extraLen;
		const comp = this.buf.subarray(dataStart, dataStart + entry.compressedSize);

		if (entry.compressionMethod === CM_STORE) {
			return Buffer.from(comp);
		}
		if (entry.compressionMethod === CM_DEFLATE) {
			return zlib.inflateRawSync(comp);
		}

		throw new Error(`unsupported compression method ${entry.compressionMethod} for ${fileName}`);
	}
}

type ZipEntry = {
	fileName: string;
	isDirectory: boolean;
	compressionMethod: number;
	compressedSize: number;
	uncompressedSize: number;
	localHeaderOffset: number;
};

const SIG_EOCD = 0x06054b50;
const SIG_CEN_HEADER = 0x02014b50;
const SIG_LOCAL_FILE_HEADER = 0x04034b50;

const EOCD_MIN_LEN = 22;
const EOCD_MAX_COMMENT = 0xffff; // 65535
const EOCD_SEARCH_MAX = EOCD_MIN_LEN + EOCD_MAX_COMMENT;

const CENTRAL_HEADER_FIXED_LEN = 46;
const LOCAL_HEADER_FIXED_LEN = 30;

const CM_STORE = 0;
const CM_DEFLATE = 8;

// offsets in Central Directory File Header
const OFF_CEN_COMP_METHOD = 10;
const OFF_CEN_COMP_SIZE = 20;
const OFF_CEN_UNCOMP_SIZE = 24;
const OFF_CEN_NAME_LEN = 28;
const OFF_CEN_EXTRA_LEN = 30;
const OFF_CEN_COMMENT_LEN = 32;
const OFF_CEN_LOCAL_OFFSET = 42;

// offsets in EOCD
const OFF_EOCD_TOTAL_ENTRIES = 10;
const OFF_EOCD_CEN_SIZE = 12;
const OFF_EOCD_CEN_OFFSET = 16;
const OFF_EOCD_COMMENT_LEN = 20;

// offsets in Local File Header
const OFF_LH_FILENAME_LEN = 26;
const OFF_LH_EXTRA_LEN = 28;

/**
 * 校验 zip 是否可解析 + 必须包含根目录 courses/
 * 返回 ZipReader（后续处理 courses/ 文件时可直接用）
 */
export function validateZipAndRootCoursesDir(archive: Buffer): ZipValidateResult {
	try {
		const entries = parseCentralDirectory(archive);
		const zip = new ZipReader(archive, entries);

		// 必须有 courses/ 目录（目录 entry 或者任何 courses/ 前缀的文件都算）
		if (!zip.hasPathPrefix("courses/")) {
			return { ok: false, message: "Missing root courses directory" };
		}

		return { ok: true, zip };
	} catch {
		return { ok: false, message: "Data is not in a valid zip format" };
	}
}

/**
 * 解析 Central Directory（不依赖第三方库）
 * - 找 EOCD（从文件尾部反向扫描）
 * - 读取 central directory offset/size
 * - 遍历每个 central header，提取 entry 元信息
 */
function parseCentralDirectory(buf: Buffer): ZipEntry[] {
	const eocd = readEocdMeta(buf);

	if (eocd.cenOffset + eocd.cenSize > buf.length) {
		throw new Error("central directory out of bounds");
	}

	const entries: ZipEntry[] = [];
	let p = eocd.cenOffset;

	for (let i = 0; i < eocd.totalEntries; i++) {
		const { entry, nextPtr } = readCentralEntryAt(buf, p);
		entries.push(entry);
		p = assertCentralPtrProgress(buf, nextPtr, eocd);
	}

	return entries;
}

type EocdMeta = {
	totalEntries: number;
	cenSize: number;
	cenOffset: number;
};

function readEocdMeta(buf: Buffer): EocdMeta {
	const eocdOffset = findEocdOffset(buf);
	return {
		totalEntries: buf.readUInt16LE(eocdOffset + OFF_EOCD_TOTAL_ENTRIES),
		cenSize: buf.readUInt32LE(eocdOffset + OFF_EOCD_CEN_SIZE),
		cenOffset: buf.readUInt32LE(eocdOffset + OFF_EOCD_CEN_OFFSET),
	};
}

function readCentralEntryAt(buf: Buffer, p: number): { entry: ZipEntry; nextPtr: number } {
	const sig = buf.readUInt32LE(p);
	if (sig !== SIG_CEN_HEADER) {
		throw new Error("invalid central dir header signature");
	}

	const compressionMethod = buf.readUInt16LE(p + OFF_CEN_COMP_METHOD);
	const compressedSize = buf.readUInt32LE(p + OFF_CEN_COMP_SIZE);
	const uncompressedSize = buf.readUInt32LE(p + OFF_CEN_UNCOMP_SIZE);

	const nameLen = buf.readUInt16LE(p + OFF_CEN_NAME_LEN);
	const extraLen = buf.readUInt16LE(p + OFF_CEN_EXTRA_LEN);
	const commentLen = buf.readUInt16LE(p + OFF_CEN_COMMENT_LEN);

	const localHeaderOffset = buf.readUInt32LE(p + OFF_CEN_LOCAL_OFFSET);

	const { fileName, isDirectory, nameEnd } = readCentralEntryName(buf, p, nameLen);

	const entry: ZipEntry = {
		fileName,
		isDirectory,
		compressionMethod,
		compressedSize,
		uncompressedSize,
		localHeaderOffset,
	};

	const nextPtr = nameEnd + extraLen + commentLen;
	return { entry, nextPtr };
}

function findEocdOffset(buf: Buffer): number {
	const maxBack = Math.min(buf.length, EOCD_SEARCH_MAX);
	const start = buf.length - maxBack;

	for (let i = buf.length - EOCD_MIN_LEN; i >= start; i--) {
		if (buf.readUInt32LE(i) === SIG_EOCD) {
			const commentLen = buf.readUInt16LE(i + OFF_EOCD_COMMENT_LEN);
			if (i + EOCD_MIN_LEN + commentLen === buf.length) {
				return i;
			}
		}
	}

	throw new Error("EOCD not found");
}

function readCentralEntryName(
	buf: Buffer,
	p: number,
	nameLen: number
): { fileName: string; isDirectory: boolean; nameEnd: number } {
	const nameStart = p + CENTRAL_HEADER_FIXED_LEN;
	const nameEnd = nameStart + nameLen;

	if (nameEnd > buf.length) {
		throw new Error("file name out of bounds");
	}

	const fileName = buf.toString("utf8", nameStart, nameEnd);
	return { fileName, isDirectory: fileName.endsWith("/"), nameEnd };
}

function assertCentralPtrProgress(buf: Buffer, p: number, eocd: EocdMeta): number {
	// 原逻辑保留：给点宽松，但明显越界就算坏 zip
	if (p > eocd.cenOffset + eocd.cenSize + CENTRAL_HEADER_FIXED_LEN) {
		if (p > buf.length) throw new Error("central dir parse out of bounds");
	}
	return p;
}
