export type MField = "avg" | "pass" | "fail" | "audit" | "year";
export type SField = "title" | "dept" | "code" | "instructor";
export type Key = MField | SField;

export type Query = {
	WHERE: unknown;
	OPTIONS: unknown;
};

export type ValidatedQuery = {
	where: Filter; // “match all” 用 special filter
	columns: Key[];
	order?: Key;
};

export type Filter =
	| { kind: "ALL" }
	| { kind: "AND"; filters: Filter[] }
	| { kind: "OR"; filters: Filter[] }
	| { kind: "NOT"; filter: Filter }
	| { kind: "M"; op: "LT" | "GT" | "EQ"; key: MField; value: number }
	| { kind: "S"; key: SField; pattern: string }; // raw pattern with optional * at ends

export type Course = {
	id: string; // stable ordering key
	title?: string;
	dept?: string;
	code?: string;
};
