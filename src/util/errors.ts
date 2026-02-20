export type ErrorBody = { error: string; fields?: Record<string, string>; message?: string; [key: string]: unknown };

export class HttpError extends Error {
	public readonly status: number;
	public readonly body: ErrorBody;

	public constructor(status: number, body: ErrorBody) {
		super(body.error ?? body.message ?? "Error");
		this.status = status;
		this.body = body;
	}
}
