import type { DatasetKind } from "../../storage/schema";

export type CourseMField = "avg" | "pass" | "fail" | "audit" | "year";
export type CourseSField = "title" | "dept" | "code" | "instructor";

export type FacilitiesMField = "lat" | "lon" | "seats";
export type FacilitiesSField = "address" | "building" | "furniture" | "href" | "name" | "number" | "type";

export type MField = CourseMField | FacilitiesMField;
export type SField = CourseSField | FacilitiesSField;
export type Key = MField | SField;
export type ApplyToken = "MAX" | "MIN" | "AVG" | "COUNT" | "SUM";
export type Direction = "UP" | "DOWN";

export type Query = {
	WHERE: unknown;
	OPTIONS: unknown;
	TRANSFORMATIONS?: unknown;
};

export type SortSpec = { kind: "single"; key: string } | { kind: "multi"; dir: Direction; keys: string[] };

export type ApplyRule = {
	applyKey: string;
	token: ApplyToken;
	key: Key;
};

export type ValidatedQuery = {
	kind: DatasetKind;
	where: Filter;
	columns: string[];
	order?: SortSpec;
	transformations?: {
		group: Key[];
		apply: ApplyRule[];
	};
};

export type Filter =
	| { kind: "ALL" }
	| { kind: "AND"; filters: Filter[] }
	| { kind: "OR"; filters: Filter[] }
	| { kind: "NOT"; filter: Filter }
	| { kind: "M"; op: "LT" | "GT" | "EQ"; key: MField; value: number }
	| { kind: "S"; key: SField; pattern: string };
