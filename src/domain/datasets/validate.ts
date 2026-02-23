// src/domain/datasets/validate.ts
import JSZip from "jszip";

// 严格按照 Spec 要求的报错文本
export type DatasetFatalMessage = "Data is not in a valid zip format" | "Missing root courses directory";

export type ZipValidateResult = { ok: true; zip: JSZip } | { ok: false; message: DatasetFatalMessage };

/**
 * 校验 zip 是否可解析 + 必须包含根目录 courses/
 * 使用老师要求的全异步 JSZip，绝对不会阻塞服务器
 */
export async function validateZipAndRootCoursesDir(archive: Buffer): Promise<ZipValidateResult> {
	try {
		// 1. 尝试解压 (如果传进来的不是合法 zip，这里会抛出异常被 catch 抓住)
		const zip = await JSZip.loadAsync(archive);

		// 2. 检查有没有 courses/ 目录前缀
		let hasCoursesDir = false;
		zip.forEach((relativePath) => {
			if (relativePath.startsWith("courses/")) {
				hasCoursesDir = true;
			}
		});

		if (!hasCoursesDir) {
			return { ok: false, message: "Missing root courses directory" };
		}

		return { ok: true, zip };
	} catch (error) {
		return { ok: false, message: "Data is not in a valid zip format" };
	}
}
