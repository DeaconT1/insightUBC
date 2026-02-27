<template>
  <div class="min-h-screen px-6 py-10">
    <div class="mx-auto max-w-6xl space-y-6">
      <section class="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 class="text-3xl font-bold text-gray-900">InsightUBC</h1>
            <p class="mt-1 text-sm text-gray-500">Browse all courses, then open a course to view its sections.</p>
          </div>

          <button
            type="button"
            class="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="datasetBusy"
            @click="uploadDataset"
          >
            <span v-if="datasetBusy" class="inline-flex items-center gap-2">
              <span class="inline-block h-4 w-4 animate-spin rounded-full border-2 border-gray-300 border-t-gray-700"></span>
              Uploading
            </span>
            <span v-else>Upload Dataset</span>
          </button>
        </div>

        <div class="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs text-gray-500">Zip archive</label>
            <input
              type="file"
              accept=".zip,application/zip"
              class="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm"
              @change="onArchiveSelected"
            />
          </div>

          <div class="rounded-xl border border-gray-100 bg-gray-50 p-3 text-sm text-gray-700">
            <div><span class="font-medium">Kind:</span> course_offerings</div>
            <div><span class="font-medium">Selected file:</span> {{ selectedArchiveName || "none" }}</div>
          </div>
        </div>

        <div v-if="uploadJob" class="mt-4 rounded-xl border border-gray-100 bg-gray-50 p-4 text-sm">
          <div class="flex flex-wrap items-center gap-3">
            <span class="font-medium text-gray-900">Job:</span>
            <code class="rounded bg-white px-2 py-1 text-xs text-gray-700">{{ uploadJob.id }}</code>
            <span
              class="rounded-full px-2 py-1 text-xs"
              :class="uploadJob.status === 'completed' ? 'bg-green-100 text-green-700' : uploadJob.status === 'failed' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'"
            >
              {{ uploadJob.status }}
            </span>
            <span v-if="uploadJob.status === 'processing'" class="inline-flex items-center gap-2 text-gray-600">
              <span class="inline-block h-4 w-4 animate-spin rounded-full border-2 border-gray-300 border-t-gray-700"></span>
              Processing
            </span>
          </div>

          <div class="mt-2 text-gray-600">{{ uploadJob.message }}</div>

          <div v-if="uploadJob.status === 'completed' && uploadJob.stats" class="mt-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
            <div class="rounded-lg bg-white p-2"><span class="font-medium">Courses added:</span> {{ uploadJob.stats.courses_added }}</div>
            <div class="rounded-lg bg-white p-2"><span class="font-medium">Courses modified:</span> {{ uploadJob.stats.courses_modified }}</div>
            <div class="rounded-lg bg-white p-2"><span class="font-medium">Sections added:</span> {{ uploadJob.stats.sections_added }}</div>
            <div class="rounded-lg bg-white p-2"><span class="font-medium">Sections modified:</span> {{ uploadJob.stats.sections_modified }}</div>
          </div>
        </div>

        <div v-if="datasetError" class="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {{ datasetError }}
        </div>
      </section>

      <section v-if="view === 'courses'" class="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
        <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 class="text-xl font-semibold text-gray-900">All Courses</h2>
            <p class="text-sm text-gray-500">View every course and filter using course search options.</p>
          </div>

          <button
            type="button"
            class="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="coursesLoading"
            @click="loadAllCourses"
          >
            <span v-if="coursesLoading" class="inline-flex items-center gap-2">
              <span class="inline-block h-4 w-4 animate-spin rounded-full border-2 border-gray-300 border-t-gray-700"></span>
              Loading
            </span>
            <span v-else>Refresh Courses</span>
          </button>
        </div>

        <div class="rounded-2xl border border-gray-100 bg-gray-50 p-4">
          <div class="mb-3 text-sm font-medium text-gray-900">Course Search</div>
          <div class="grid grid-cols-1 gap-3 md:grid-cols-5">
            <div class="md:col-span-2">
              <label class="mb-1 block text-xs text-gray-500">Department Selection</label>
              <div class="mb-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  class="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                  @click="selectAllDepartments"
                >
                  Select All
                </button>
                <button
                  type="button"
                  class="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                  @click="clearDepartmentSelection"
                >
                  Clear
                </button>
                <span class="text-xs text-gray-500">Selected: {{ courseSearch.depts.length }}</span>
              </div>
              <input
                v-model.trim="deptKeyword"
                type="text"
                placeholder="Filter departments..."
                class="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm"
              />
              <div class="mt-2 max-h-40 overflow-y-auto rounded-xl border border-gray-200 bg-white p-2">
                <label
                  v-for="dept in filteredDeptOptions"
                  :key="dept"
                  class="mb-1 flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-gray-50"
                >
                  <input
                    type="checkbox"
                    class="h-4 w-4 rounded border-gray-300"
                    :checked="courseSearch.depts.includes(dept)"
                    @change="toggleDepartment(dept)"
                  />
                  <span class="font-semibold text-gray-800">{{ dept.toUpperCase() }}</span>
                </label>
              </div>
            </div>

            <div>
              <label class="mb-1 block text-xs text-gray-500">Course ID contains</label>
              <input
                v-model.trim="courseSearch.id"
                type="text"
                placeholder="e.g. cpsc310"
                class="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label class="mb-1 block text-xs text-gray-500">Code contains</label>
              <input
                v-model.trim="courseSearch.code"
                type="text"
                placeholder="e.g. 310"
                class="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label class="mb-1 block text-xs text-gray-500">Title contains</label>
              <input
                v-model.trim="courseSearch.title"
                type="text"
                placeholder="e.g. software"
                class="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm"
              />
            </div>
          </div>
          <p class="mt-3 text-xs text-gray-500">
            <code>avg</code> is not a native field on the <code>/courses</code> endpoint. Use section filters for
            <code>avg/pass/fail/audit</code> conditions.
          </p>
        </div>

        <div class="mt-3 text-xs text-gray-500">Matched {{ visibleCourses.length }} / {{ courses.length }} courses</div>

        <div v-if="coursesError" class="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {{ coursesError }}
        </div>

        <div class="mt-4 overflow-x-auto rounded-2xl border border-gray-100 bg-white">
          <table class="min-w-full text-sm">
            <thead class="bg-gray-50 text-left text-gray-600">
              <tr>
                <th class="px-4 py-3 font-medium">
                  <button type="button" class="hover:text-gray-900" @click="setCourseSort('id')">ID {{ sortMark(courseSort, 'id') }}</button>
                </th>
                <th class="px-4 py-3 font-medium">
                  <button type="button" class="hover:text-gray-900" @click="setCourseSort('dept')">Dept {{ sortMark(courseSort, 'dept') }}</button>
                </th>
                <th class="px-4 py-3 font-medium">
                  <button type="button" class="hover:text-gray-900" @click="setCourseSort('code')">Code {{ sortMark(courseSort, 'code') }}</button>
                </th>
                <th class="px-4 py-3 font-medium">
                  <button type="button" class="hover:text-gray-900" @click="setCourseSort('title')">Title {{ sortMark(courseSort, 'title') }}</button>
                </th>
                <th class="px-4 py-3 font-medium">Overall Avg</th>
                <th class="px-4 py-3 font-medium">Action</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100">
              <tr v-for="course in visibleCourses" :key="course.id" class="hover:bg-gray-50">
                <td class="px-4 py-3 font-bold tracking-wide text-gray-900">{{ formatCourseId(course.id) }}</td>
                <td class="px-4 py-3 font-bold tracking-wide text-gray-900">{{ formatCourseDept(course.dept) }}</td>
                <td class="px-4 py-3">{{ course.code }}</td>
                <td class="px-4 py-3">
                  <div class="text-[1.03rem] font-black leading-tight tracking-tight text-gray-900">
                    {{ formatCourseTitle(course.title) }}
                  </div>
                </td>
                <td class="px-4 py-3 font-semibold text-gray-800">{{ formatCourseOverallAvg(course) }}</td>
                <td class="px-4 py-3">
                  <button
                    type="button"
                    class="rounded-lg border border-gray-200 bg-white px-3 py-1 text-sm text-gray-700 transition hover:bg-gray-50"
                    @click="openCourseSections(course)"
                  >
                    View Sections
                  </button>
                </td>
              </tr>
              <tr v-if="visibleCourses.length === 0">
                <td class="px-4 py-8 text-center text-gray-500" colspan="6">No courses matched.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-else class="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
        <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 class="text-xl font-semibold text-gray-900">
              Sections of {{ formatCourseDept(currentCourse?.dept) }} {{ currentCourse?.code }}
            </h2>
            <p class="mt-1 text-sm text-gray-500">
              Course ID:
              <span class="ml-1 inline-flex items-center rounded-md border border-gray-300 bg-white px-2 py-0.5 font-extrabold tracking-wide text-gray-900">
                {{ formatCourseId(currentCourse?.id) }}
              </span>
              <span class="mx-2 text-gray-300">|</span>
              <span class="font-medium text-gray-700">{{ formatCourseTitle(currentCourse?.title) }}</span>
            </p>
          </div>

          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              class="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm text-gray-700 transition hover:bg-gray-50"
              @click="backToCourses"
            >
              ← Back to Courses
            </button>

            <button
              type="button"
              class="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="sectionsLoading"
              @click="loadSectionsForCurrentCourse"
            >
              <span v-if="sectionsLoading" class="inline-flex items-center gap-2">
                <span class="inline-block h-4 w-4 animate-spin rounded-full border-2 border-gray-300 border-t-gray-700"></span>
                Loading
              </span>
              <span v-else>Refresh Sections</span>
            </button>
          </div>
        </div>

        <div class="rounded-2xl border border-gray-100 bg-gray-50 p-4">
          <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div class="text-sm font-medium text-gray-900">Section Search Rules</div>

            <div class="flex items-center gap-2 text-xs text-gray-600">
              <span>Combine rules with</span>
              <select v-model="sectionFilterLogic" class="rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs">
                <option value="AND">AND</option>
                <option value="OR">OR</option>
              </select>
            </div>
          </div>

          <div class="space-y-2">
            <div
              v-for="rule in sectionRules"
              :key="rule.id"
              class="grid grid-cols-1 gap-2 rounded-xl border border-gray-100 bg-white p-3 md:grid-cols-12"
            >
              <div class="md:col-span-3">
                <label class="mb-1 block text-xs text-gray-500">Field</label>
                <select
                  v-model="rule.field"
                  class="w-full rounded-lg border border-gray-200 bg-white px-2 py-2 text-sm"
                  @change="onSectionRuleFieldChanged(rule)"
                >
                  <option v-for="field in sectionFilterFields" :key="field.key" :value="field.key">
                    {{ field.label }}
                  </option>
                </select>
              </div>

              <div class="md:col-span-2">
                <label class="mb-1 block text-xs text-gray-500">Operator</label>
                <select v-model="rule.op" class="w-full rounded-lg border border-gray-200 bg-white px-2 py-2 text-sm">
                  <option v-for="op in operatorOptionsForField(rule.field)" :key="op.value" :value="op.value">
                    {{ op.label }}
                  </option>
                </select>
              </div>

              <div class="md:col-span-6">
                <label class="mb-1 block text-xs text-gray-500">Value</label>
                <input
                  v-model.trim="rule.value"
                  :type="isNumericSectionField(rule.field) ? 'number' : 'text'"
                  :placeholder="isNumericSectionField(rule.field) ? 'e.g. 85' : 'e.g. Gregor'"
                  class="w-full rounded-lg border border-gray-200 bg-white px-2 py-2 text-sm"
                />
              </div>

              <div class="md:col-span-1 flex items-end justify-end">
                <button
                  type="button"
                  class="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
                  :disabled="sectionRules.length <= 1"
                  @click="removeSectionRule(rule.id)"
                >
                  Remove
                </button>
              </div>
            </div>
          </div>

          <div class="mt-3">
            <button
              type="button"
              class="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm text-gray-700 transition hover:bg-gray-50"
              @click="addSectionRule"
            >
              Add Rule
            </button>
          </div>
        </div>

        <div class="mt-3 text-xs text-gray-500">Matched {{ visibleSections.length }} / {{ sections.length }} sections</div>

        <div v-if="sectionsError" class="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {{ sectionsError }}
        </div>

        <div class="mt-4 overflow-x-auto rounded-2xl border border-gray-100 bg-white">
          <table class="min-w-full text-sm">
            <thead class="bg-gray-50 text-left text-gray-600">
              <tr>
                <th class="px-4 py-3 font-medium">
                  <button type="button" class="hover:text-gray-900" @click="setSectionSort('id')">Section {{ sortMark(sectionSort, 'id') }}</button>
                </th>
                <th class="px-4 py-3 font-medium">
                  <button type="button" class="hover:text-gray-900" @click="setSectionSort('instructor')">Instructor(s) {{ sortMark(sectionSort, 'instructor') }}</button>
                </th>
                <th class="px-4 py-3 font-medium">
                  <button type="button" class="hover:text-gray-900" @click="setSectionSort('year')">Year {{ sortMark(sectionSort, 'year') }}</button>
                </th>
                <th class="px-4 py-3 font-medium">
                  <button type="button" class="hover:text-gray-900" @click="setSectionSort('avg')">Avg {{ sortMark(sectionSort, 'avg') }}</button>
                </th>
                <th class="px-4 py-3 font-medium">Pass</th>
                <th class="px-4 py-3 font-medium">Fail</th>
                <th class="px-4 py-3 font-medium">Audit</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100">
              <tr v-for="section in visibleSections" :key="section.id" class="hover:bg-gray-50">
                <td class="px-4 py-3">{{ section.id }}</td>
                <td class="px-4 py-3">
                  <div class="flex flex-wrap gap-1.5">
                    <span
                      v-for="(name, idx) in instructorDisplayList(section.instructor)"
                      :key="`${section.id}_${idx}`"
                      class="inline-flex items-center rounded-md border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs font-semibold text-gray-800"
                    >
                      {{ name }}
                    </span>
                  </div>
                </td>
                <td class="px-4 py-3">{{ section.year }}</td>
                <td class="px-4 py-3">{{ section.avg }}</td>
                <td class="px-4 py-3">{{ section.pass }}</td>
                <td class="px-4 py-3">{{ section.fail }}</td>
                <td class="px-4 py-3">{{ section.audit }}</td>
              </tr>
              <tr v-if="visibleSections.length === 0">
                <td class="px-4 py-8 text-center text-gray-500" colspan="7">No sections matched.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { getJson, postForm, postJson } from "./api";

const view = ref("courses");

const courses = ref([]);
const coursesLoading = ref(false);
const coursesError = ref("");
const courseOverallAvgByKey = ref({});
const courseSort = ref({ key: "id", dir: "asc" });
const courseSearch = ref({
  depts: [],
  id: "",
  code: "",
  title: "",
});
const deptKeyword = ref("");

const currentCourse = ref(null);
const sections = ref([]);
const sectionsLoading = ref(false);
const sectionsError = ref("");
const sectionSort = ref({ key: "year", dir: "asc" });
const sectionFilterFields = [
  { key: "id", label: "Section ID", type: "string" },
  { key: "instructor", label: "Instructor", type: "string" },
  { key: "year", label: "Year", type: "number" },
  { key: "avg", label: "Average", type: "number" },
  { key: "pass", label: "Pass", type: "number" },
  { key: "fail", label: "Fail", type: "number" },
  { key: "audit", label: "Audit", type: "number" },
];
const sectionFilterLogic = ref("AND");
const sectionRules = ref([makeSectionRule("avg")]);

const archiveFile = ref(null);
const selectedArchiveName = ref("");
const datasetBusy = ref(false);
const datasetError = ref("");
const uploadJob = ref(null);
let uploadPollTimer = null;

const numericOperatorOptions = [
  { value: ">", label: ">" },
  { value: "<", label: "<" },
  { value: "=", label: "=" },
  { value: ">=", label: ">=" },
  { value: "<=", label: "<=" },
];

const stringOperatorOptions = [
  { value: "contains", label: "contains" },
  { value: "=", label: "=" },
  { value: "startsWith", label: "starts with" },
  { value: "endsWith", label: "ends with" },
];

function makeSectionRule(initialField = "avg") {
  const normalizedField = sectionFilterFields.some((f) => f.key === initialField) ? initialField : "avg";
  return {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    field: normalizedField,
    op: isNumericSectionField(normalizedField) ? ">" : "contains",
    value: "",
  };
}

const courseDeptOptions = computed(() => {
  const unique = new Set();
  for (const c of courses.value) {
    if (typeof c.dept === "string" && c.dept) {
      unique.add(c.dept);
    }
  }
  return [...unique].sort((a, b) => a.localeCompare(b));
});

const filteredDeptOptions = computed(() => {
  const keyword = deptKeyword.value.trim().toLowerCase();
  if (!keyword) {
    return courseDeptOptions.value;
  }
  return courseDeptOptions.value.filter((dept) => dept.toLowerCase().includes(keyword));
});

const visibleCourses = computed(() => {
  const idNeedle = courseSearch.value.id.trim().toLowerCase();
  const codeNeedle = courseSearch.value.code.trim().toLowerCase();
  const titleNeedle = courseSearch.value.title.trim().toLowerCase();
  const selectedDepts = courseSearch.value.depts;

  let rows = courses.value.filter((course) => {
    if (selectedDepts.length > 0 && !selectedDepts.includes(course.dept)) {
      return false;
    }

    if (idNeedle && !String(course.id || "").toLowerCase().includes(idNeedle)) {
      return false;
    }

    if (codeNeedle && !String(course.code || "").toLowerCase().includes(codeNeedle)) {
      return false;
    }

    if (titleNeedle && !String(course.title || "").toLowerCase().includes(titleNeedle)) {
      return false;
    }

    return true;
  });

  rows = rows.slice().sort((a, b) => compareBySort(a, b, courseSort.value));
  return rows;
});

const visibleSections = computed(() => {
  const activeRules = sectionRules.value.filter((rule) => String(rule.value || "").trim() !== "");

  let rows = sections.value.slice();
  if (activeRules.length > 0) {
    rows = rows.filter((section) => {
      if (sectionFilterLogic.value === "OR") {
        return activeRules.some((rule) => evaluateSectionRule(section, rule));
      }
      return activeRules.every((rule) => evaluateSectionRule(section, rule));
    });
  }

  rows = rows.slice().sort((a, b) => compareBySort(a, b, sectionSort.value));
  return rows;
});

function compareBySort(a, b, sortSpec) {
  const dir = sortSpec.dir === "asc" ? 1 : -1;
  const av = sortSpec.key === "instructor" ? formatInstructorName(a.instructor) : a[sortSpec.key];
  const bv = sortSpec.key === "instructor" ? formatInstructorName(b.instructor) : b[sortSpec.key];

  if (typeof av === "number" && typeof bv === "number") {
    return (av - bv) * dir;
  }

  return String(av || "").localeCompare(String(bv || "")) * dir;
}

function normalizeCourseText(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}

function formatCourseTitle(value) {
  const normalized = normalizeCourseText(value);
  if (!normalized) {
    return "Untitled Course";
  }
  return toTitleCaseSegment(normalized);
}

function formatCourseId(value) {
  return String(value || "").toUpperCase();
}

function formatCourseDept(value) {
  return String(value || "").toUpperCase();
}

function toTitleCaseSegment(segment) {
  return String(segment || "")
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((word) => {
      if (/^[A-Z]{2,4}$/.test(word)) {
        return word;
      }

      const lower = word.toLowerCase();
      return lower.replace(/(^|[-'’])([a-z])/g, (_m, p1, p2) => `${p1}${p2.toUpperCase()}`);
    })
    .join(" ");
}

function formatInstructorName(value) {
  return instructorDisplayList(value).join(", ");
}

function normalizeInstructorToken(token) {
  const cleaned = normalizeCourseText(token);
  if (!cleaned) {
    return "";
  }

  if (cleaned.includes(",")) {
    const chunks = cleaned.split(",").map((part) => toTitleCaseSegment(part)).filter(Boolean);
    if (chunks.length >= 2) {
      const [last, ...rest] = chunks;
      return `${rest.join(" ")} ${last}`.trim();
    }
    return chunks[0] || "";
  }

  return toTitleCaseSegment(cleaned);
}

function instructorDisplayList(value) {
  const cleaned = normalizeCourseText(value);
  if (!cleaned || /^n\/a$/i.test(cleaned) || /^none$/i.test(cleaned)) {
    return ["TBA"];
  }

  const rawTokens = cleaned.includes(";") ? cleaned.split(";") : [cleaned];
  const normalized = rawTokens.map((token) => normalizeInstructorToken(token)).filter(Boolean);
  if (normalized.length === 0) {
    return ["TBA"];
  }
  return normalized;
}

function toggleDepartment(dept) {
  const exists = courseSearch.value.depts.includes(dept);
  if (exists) {
    courseSearch.value.depts = courseSearch.value.depts.filter((item) => item !== dept);
    return;
  }
  courseSearch.value.depts = [...courseSearch.value.depts, dept];
}

function clearDepartmentSelection() {
  courseSearch.value.depts = [];
}

function selectAllDepartments() {
  courseSearch.value.depts = [...courseDeptOptions.value];
}

function courseOverallKey(dept, code) {
  return `${String(dept || "").trim().toLowerCase()}::${String(code || "").trim().toLowerCase()}`;
}

function formatCourseOverallAvg(course) {
  const key = courseOverallKey(course.dept, course.code);
  const v = courseOverallAvgByKey.value[key];
  if (!Number.isFinite(v)) {
    return "-";
  }
  return Number(v).toFixed(2);
}

function getSectionFieldMeta(fieldKey) {
  return sectionFilterFields.find((field) => field.key === fieldKey) || sectionFilterFields[0];
}

function isNumericSectionField(fieldKey) {
  return getSectionFieldMeta(fieldKey).type === "number";
}

function operatorOptionsForField(fieldKey) {
  return isNumericSectionField(fieldKey) ? numericOperatorOptions : stringOperatorOptions;
}

function onSectionRuleFieldChanged(rule) {
  const operators = operatorOptionsForField(rule.field);
  const allowedValues = operators.map((op) => op.value);
  if (!allowedValues.includes(rule.op)) {
    rule.op = operators[0].value;
  }
}

function addSectionRule() {
  sectionRules.value.push(makeSectionRule("avg"));
}

function removeSectionRule(ruleId) {
  if (sectionRules.value.length <= 1) {
    return;
  }
  sectionRules.value = sectionRules.value.filter((rule) => rule.id !== ruleId);
}

function evaluateSectionRule(section, rule) {
  const meta = getSectionFieldMeta(rule.field);
  const input = String(rule.value || "").trim();
  if (!input) {
    return true;
  }

  if (meta.type === "number") {
    const left = Number(section[meta.key]);
    const right = Number(input);
    if (!Number.isFinite(right)) {
      return true;
    }
    if (!Number.isFinite(left)) {
      return false;
    }

    if (rule.op === ">") return left > right;
    if (rule.op === "<") return left < right;
    if (rule.op === ">=") return left >= right;
    if (rule.op === "<=") return left <= right;
    return left === right;
  }

  const leftRaw = meta.key === "instructor" ? formatInstructorName(section.instructor) : String(section[meta.key] || "");
  const left = leftRaw.toLowerCase();
  const right = input.toLowerCase();

  if (rule.op === "=") return left === right;
  if (rule.op === "startsWith") return left.startsWith(right);
  if (rule.op === "endsWith") return left.endsWith(right);
  return left.includes(right);
}

function sortMark(sortSpec, key) {
  if (sortSpec.key !== key) return "";
  return sortSpec.dir === "asc" ? "↑" : "↓";
}

function setCourseSort(key) {
  if (courseSort.value.key === key) {
    courseSort.value.dir = courseSort.value.dir === "asc" ? "desc" : "asc";
    return;
  }
  courseSort.value = { key, dir: "asc" };
}

function setSectionSort(key) {
  if (sectionSort.value.key === key) {
    sectionSort.value.dir = sectionSort.value.dir === "asc" ? "desc" : "asc";
    return;
  }
  sectionSort.value = { key, dir: "asc" };
}

function toErrorMessage(prefix, error) {
  if (!error) return prefix;

  const body = error.body;
  if (body && typeof body === "object") {
    if (typeof body.message === "string") return `${prefix}: ${body.message}`;
    if (typeof body.error === "string") return `${prefix}: ${body.error}`;
    if (body.fields && typeof body.fields === "object") {
      const text = Object.entries(body.fields)
        .map(([k, v]) => `${k}: ${String(v)}`)
        .join(", ");
      if (text) return `${prefix}: ${text}`;
    }
  }

  if (typeof error.message === "string" && error.message) {
    return `${prefix}: ${error.message}`;
  }

  return prefix;
}

function clearUploadPolling() {
  if (uploadPollTimer !== null) {
    clearInterval(uploadPollTimer);
    uploadPollTimer = null;
  }
}

function onArchiveSelected(event) {
  const input = event.target;
  const file = input.files && input.files[0] ? input.files[0] : null;
  archiveFile.value = file;
  selectedArchiveName.value = file ? file.name : "";
}

async function fetchAllByPagination(baseUrl) {
  const limit = 5000;
  let offset = 0;
  let total = Number.POSITIVE_INFINITY;
  const out = [];

  while (offset < total) {
    const page = await getJson(`${baseUrl}?limit=${limit}&offset=${offset}`);
    const items = Array.isArray(page.items) ? page.items : [];
    out.push(...items);

    const pageTotal = Number(page.total || out.length);
    const pageOffset = Number(page.offset || offset);
    const pageLimit = Number(page.limit || limit);

    total = pageTotal;
    offset = pageOffset + pageLimit;

    if (items.length === 0) {
      break;
    }
  }

  return out;
}

async function loadCourseOverallAverages() {
  const body = {
    kind: "course_offerings",
    query: {
      WHERE: { EQ: { year: 1900 } },
      OPTIONS: { COLUMNS: ["dept", "code", "avg"] },
    },
  };

  try {
    const rows = await postJson("/api/v1/search", body);
    if (!Array.isArray(rows)) {
      courseOverallAvgByKey.value = {};
      return;
    }

    const aggregate = {};
    for (const row of rows) {
      const key = courseOverallKey(row.dept, row.code);
      const avg = Number(row.avg);
      if (!Number.isFinite(avg)) {
        continue;
      }
      const existing = aggregate[key] || { sum: 0, count: 0 };
      existing.sum += avg;
      existing.count += 1;
      aggregate[key] = existing;
    }

    const next = {};
    for (const [key, value] of Object.entries(aggregate)) {
      if (value.count > 0) {
        next[key] = value.sum / value.count;
      }
    }
    courseOverallAvgByKey.value = next;
  } catch {
    courseOverallAvgByKey.value = {};
  }
}

async function loadAllCourses() {
  coursesLoading.value = true;
  coursesError.value = "";

  try {
    const allCourses = await fetchAllByPagination("/api/v1/courses");
    courses.value = allCourses.slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
    await loadCourseOverallAverages();

    if (currentCourse.value) {
      const latest = courses.value.find((c) => c.id === currentCourse.value.id);
      currentCourse.value = latest || currentCourse.value;
    }
  } catch (error) {
    courses.value = [];
    courseOverallAvgByKey.value = {};
    coursesError.value = toErrorMessage("Failed to load courses", error);
  } finally {
    coursesLoading.value = false;
  }
}

async function loadSectionsForCourse(courseId) {
  sectionsLoading.value = true;
  sectionsError.value = "";

  try {
    const encoded = encodeURIComponent(courseId);
    const allSections = await fetchAllByPagination(`/api/v1/courses/${encoded}/sections`);
    sections.value = allSections.filter((section) => Number(section.year) !== 1900);
  } catch (error) {
    sections.value = [];
    sectionsError.value = toErrorMessage("Failed to load sections", error);
  } finally {
    sectionsLoading.value = false;
  }
}

async function openCourseSections(course) {
  currentCourse.value = { ...course };
  view.value = "sections";
  sectionFilterLogic.value = "AND";
  sectionRules.value = [makeSectionRule("avg")];

  await loadSectionsForCourse(course.id);
}

async function loadSectionsForCurrentCourse() {
  if (!currentCourse.value) return;
  await loadSectionsForCourse(currentCourse.value.id);
}

function backToCourses() {
  view.value = "courses";
}

async function pollDatasetStatus(jobId) {
  try {
    const next = await getJson(`/api/v1/datasets/${encodeURIComponent(jobId)}`);
    uploadJob.value = next;

    if (next.status === "completed") {
      clearUploadPolling();
      datasetError.value = "";
      await loadAllCourses();

      if (currentCourse.value) {
        await loadSectionsForCurrentCourse();
      }

      return;
    }

    if (next.status === "failed") {
      clearUploadPolling();
      datasetError.value = next.message || "Dataset processing failed";
    }
  } catch (error) {
    clearUploadPolling();
    datasetError.value = toErrorMessage("Failed to read upload status", error);
  }
}

function startUploadPolling(jobId) {
  clearUploadPolling();
  void pollDatasetStatus(jobId);

  uploadPollTimer = setInterval(() => {
    void pollDatasetStatus(jobId);
  }, 1200);
}

async function uploadDataset() {
  if (!archiveFile.value) {
    datasetError.value = "Please select a zip file to upload.";
    return;
  }

  datasetBusy.value = true;
  datasetError.value = "";

  try {
    const formData = new FormData();
    formData.append("kind", "course_offerings");
    formData.append("archive", archiveFile.value);

    const created = await postForm("/api/v1/datasets", formData);
    uploadJob.value = created;

    if (created && typeof created.id === "string") {
      startUploadPolling(created.id);
    }
  } catch (error) {
    datasetError.value = toErrorMessage("Dataset upload failed", error);
  } finally {
    datasetBusy.value = false;
  }
}

onMounted(async () => {
  await loadAllCourses();
});

onBeforeUnmount(() => {
  clearUploadPolling();
});
</script>
