<template>
  <section class="overflow-hidden rounded-[32px] border border-slate-200 bg-[radial-gradient(circle_at_top_left,_rgba(14,165,233,0.18),_transparent_34%),radial-gradient(circle_at_top_right,_rgba(16,185,129,0.16),_transparent_28%),linear-gradient(180deg,#ffffff_0%,#f8fafc_100%)] p-6 shadow-[0_22px_70px_rgba(15,23,42,0.08)]">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div class="max-w-3xl">
        <div class="text-xs font-bold uppercase tracking-[0.28em] text-sky-700">Interactive Insights</div>
        <h3
          class="mt-2 text-3xl font-semibold tracking-tight text-slate-900"
          style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
        >
          Explore the data
        </h3>
        <p class="mt-2 text-sm leading-6 text-slate-600">3 charts. Same tables.</p>
      </div>

      <div class="flex flex-wrap items-center gap-3">
        <button
          type="button"
          class="rounded-2xl bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800"
          @click="toggleExpanded"
        >
          {{ expanded ? "Hide Insights" : "Explore Insights" }}
        </button>

        <button
          v-if="expanded"
          type="button"
          class="rounded-2xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          :disabled="loading"
          @click="refreshInsights"
        >
          {{ loading ? "Refreshing..." : "Refresh Data" }}
        </button>
      </div>
    </div>

    <div v-if="expanded" class="mt-6 space-y-6">
      <div v-if="error" class="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
        {{ error }}
      </div>

      <div v-if="loading" class="rounded-2xl border border-slate-200 bg-white/80 px-4 py-5 text-sm text-slate-600 shadow-sm">
        Loading insight data...
      </div>

      <template v-else>
        <div class="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <button
            v-for="card in insightCards"
            :key="card.id"
            type="button"
            class="group rounded-[28px] border p-5 text-left transition duration-200"
            :class="activeInsight === card.id ? card.activeClass : card.idleClass"
            @click="activeInsight = card.id"
          >
            <div class="flex items-center justify-between gap-3">
              <div>
                <div class="text-xs font-bold uppercase tracking-[0.26em]" :class="card.eyebrowClass">{{ card.eyebrow }}</div>
                <div
                  class="mt-2 text-2xl font-semibold tracking-tight text-slate-900"
                  style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
                >
                  {{ card.title }}
                </div>
              </div>
              <div class="rounded-2xl px-3 py-2 text-xs font-bold uppercase tracking-[0.18em]" :class="card.badgeClass">
                {{ card.badge }}
              </div>
            </div>
            <p class="mt-3 text-sm leading-6 text-slate-600">{{ card.description }}</p>
          </button>
        </div>

        <div v-if="activeInsight === 'departments'" class="space-y-4">
          <div class="grid grid-cols-1 gap-4 rounded-[28px] border border-slate-200 bg-white/80 p-4 shadow-sm md:grid-cols-2">
            <div>
              <label class="mb-2 block text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Search department</label>
              <input
                v-model.trim="departmentSearchTerm"
                type="text"
                placeholder="e.g. cpsc, math, econ"
                class="w-full rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium text-slate-700"
              />
              <div class="mt-3 flex max-h-28 flex-wrap gap-2 overflow-y-auto">
                <button
                  type="button"
                  class="rounded-full border px-3 py-1.5 text-xs font-semibold transition"
                  :class="selectedDepts.length === 0 ? 'border-sky-500 bg-sky-500 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50'"
                  @click="clearSelectedDepts"
                >
                  Clear selection
                </button>
                <button
                  v-for="dept in snapshotDepartmentMatches"
                  :key="`snapshot_${dept}`"
                  type="button"
                  class="rounded-full border px-3 py-1.5 text-xs font-semibold transition"
                  :class="selectedDepts.includes(dept) ? 'border-sky-500 bg-sky-500 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50'"
                  @click="toggleSelectedDept(dept)"
                >
                  {{ dept.toUpperCase() }}
                </button>
              </div>
              <div class="mt-3 text-sm font-semibold text-slate-600">Selected: {{ selectedDepts.length }} department(s)</div>
            </div>
            <div class="rounded-3xl bg-sky-50 p-4">
              <div class="text-xs font-bold uppercase tracking-[0.22em] text-sky-700">Cross-filter</div>
              <div class="mt-2 text-sm leading-6 text-slate-700">Click bars to add or remove departments.</div>
              <div class="mt-3 text-sm font-semibold text-slate-900">
                Current focus: {{ selectedDeptSummary }}
              </div>
            </div>
          </div>

          <div
            v-if="selectedDepts.length === 0"
            class="rounded-[28px] border border-dashed border-sky-300 bg-sky-50/70 px-6 py-10 text-center text-slate-700"
          >
            <div class="text-sm font-semibold uppercase tracking-[0.22em] text-sky-700">Selection required</div>
            <div
              class="mt-3 text-2xl font-semibold tracking-tight text-slate-900"
              style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
            >
              Choose a department
            </div>
            <div class="mt-2 text-sm leading-6 text-slate-600">Only selected departments appear here.</div>
          </div>
          <DepartmentPerformanceChart
            v-else
            :rows="visibleDepartmentRows"
            :active-depts="selectedDepts"
            @select-dept="handleDepartmentSelection"
          />
        </div>

        <div v-else-if="activeInsight === 'courses'" class="space-y-4">
          <div class="grid grid-cols-1 gap-4 rounded-[28px] border border-slate-200 bg-white/80 p-4 shadow-sm md:grid-cols-3">
            <div>
              <label class="mb-2 block text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Search department</label>
              <input
                v-model.trim="riskDepartmentSearchTerm"
                type="text"
                placeholder="Search a major or dept code"
                class="w-full rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium text-slate-700"
              />
              <div class="mt-3 flex max-h-28 flex-wrap gap-2 overflow-y-auto">
                <button
                  type="button"
                  class="rounded-full border px-3 py-1.5 text-xs font-semibold transition"
                  :class="selectedDepts.length === 0 ? 'border-rose-500 bg-rose-500 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-rose-300 hover:bg-rose-50'"
                  @click="clearSelectedDepts"
                >
                  Clear selection
                </button>
                <button
                  v-for="dept in riskDepartmentMatches"
                  :key="`risk_${dept}`"
                  type="button"
                  class="rounded-full border px-3 py-1.5 text-xs font-semibold transition"
                  :disabled="!selectedDepts.includes(dept) && selectedDepts.length >= maxRiskDepartments"
                  :class="
                    selectedDepts.includes(dept)
                      ? 'border-rose-500 bg-rose-500 text-white'
                      : selectedDepts.length >= maxRiskDepartments
                        ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-rose-300 hover:bg-rose-50'
                  "
                  @click="toggleSelectedDept(dept)"
                >
                  {{ dept.toUpperCase() }}
                </button>
              </div>
              <div class="mt-3 text-sm font-semibold text-slate-600">Selected: {{ selectedDepts.length }} / {{ maxRiskDepartments }} department(s)</div>
            </div>
            <div>
              <label class="mb-2 block text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Minimum enrollment proxy</label>
              <input v-model.number="minEnrollment" type="range" min="80" max="900" step="20" class="w-full accent-rose-500" />
              <div class="mt-2 text-sm font-semibold text-slate-600">{{ minEnrollment }} students</div>
              <label class="mt-4 mb-2 block text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Minimum average grade</label>
              <input v-model.number="minCourseAverage" type="range" min="50" max="95" step="1" class="w-full accent-rose-500" />
              <div class="mt-2 text-sm font-semibold text-slate-600">{{ minCourseAverage }} avg</div>
            </div>
            <div class="rounded-3xl bg-white p-4 ring-1 ring-slate-200">
              <div class="text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Current filter</div>
              <div
                class="mt-2 text-lg font-semibold tracking-tight text-slate-900"
                style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
              >
                {{ selectedDeptSummary }}
              </div>
              <div class="mt-2 text-sm leading-6 text-slate-600">Pick up to {{ maxRiskDepartments }} departments. Min enrollment: {{ minEnrollment }}. Min avg: {{ minCourseAverage }}.</div>
              <div class="mt-4 text-sm font-semibold text-slate-900">{{ filteredCourseRows.length }} courses currently shown</div>
            </div>
          </div>

          <div
            v-if="selectedDepts.length === 0"
            class="rounded-[28px] border border-dashed border-rose-300 bg-rose-50/70 px-6 py-10 text-center text-slate-700"
          >
            <div class="text-sm font-semibold uppercase tracking-[0.22em] text-rose-700">Selection required</div>
            <div
              class="mt-3 text-2xl font-semibold tracking-tight text-slate-900"
              style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
            >
              Choose a department
            </div>
            <div class="mt-2 text-sm leading-6 text-slate-600">Only selected departments appear here.</div>
          </div>
          <CourseRiskScatterChart v-else :rows="filteredCourseRows" />
        </div>

        <div v-else class="space-y-4">
          <div class="space-y-4 rounded-[28px] border border-slate-200 bg-white/80 p-4 shadow-sm">
            <div class="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <label class="mb-2 block text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Top buildings by</label>
                <select v-model="facilityRankingMetric" class="w-full rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium text-slate-700">
                  <option value="totalSeats">Total seats</option>
                  <option value="roomCount">Room count</option>
                </select>
              </div>
              <div>
                <label class="mb-2 block text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Buildings shown</label>
                <input
                  v-model.number="facilityTopN"
                  type="range"
                  min="8"
                  max="24"
                  step="1"
                  class="w-full accent-emerald-600"
                />
                <div class="mt-2 text-sm font-semibold text-slate-600">
                  {{ selectedFacilityRoomType ? `Top ${facilityTopN} matching buildings` : `Top ${facilityTopN} buildings` }}
                </div>
              </div>
              <div class="rounded-3xl bg-emerald-50 p-4">
                <div class="text-xs font-bold uppercase tracking-[0.22em] text-emerald-700">Planning angle</div>
                <div class="mt-2 text-sm leading-6 text-slate-700">Compare building size and room capacity.</div>
                <div class="mt-3 text-sm font-semibold text-slate-900">{{ visibleFacilitiesRows.length }} buildings currently shown</div>
              </div>
            </div>

            <div class="rounded-3xl border border-emerald-100 bg-white p-4">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div class="text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Room type collection</div>
                  <div class="mt-1 text-sm text-slate-600">Pick one room type to focus the building view.</div>
                </div>
                <button
                  type="button"
                  class="rounded-full border px-3 py-1.5 text-xs font-semibold transition"
                  :class="selectedFacilityRoomType ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-emerald-50'"
                  @click="selectedFacilityRoomType = ''"
                >
                  All room types
                </button>
              </div>

              <div class="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                <button
                  v-for="roomType in facilityRoomTypeOptions"
                  :key="roomType.type"
                  type="button"
                  class="rounded-2xl border p-3 text-left transition"
                  :class="
                    selectedFacilityRoomType === roomType.type
                      ? 'border-emerald-400 bg-emerald-50 shadow-[0_16px_32px_rgba(16,185,129,0.14)]'
                      : 'border-slate-200 bg-white hover:border-emerald-300 hover:bg-emerald-50/60'
                  "
                  @click="selectedFacilityRoomType = selectedFacilityRoomType === roomType.type ? '' : roomType.type"
                >
                  <div class="flex items-start justify-between gap-3">
                    <div class="text-sm font-semibold leading-6 text-slate-900">{{ roomType.type }}</div>
                    <div class="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-700">
                      {{ roomType.roomCount }}
                    </div>
                  </div>
                  <div class="mt-2 text-xs font-medium uppercase tracking-[0.18em] text-slate-400">
                    {{ roomType.buildingCount }} building<span v-if="roomType.buildingCount !== 1">s</span>
                  </div>
                  <div class="mt-3 h-2 overflow-hidden rounded-full bg-emerald-50">
                    <div
                      class="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-500"
                      :style="{ width: `${roomType.barWidth}%` }"
                    ></div>
                  </div>
                </button>
              </div>
              <div class="mt-4 flex justify-end text-[11px] font-medium uppercase tracking-[0.16em] text-slate-400">
                Top-right number = room count
              </div>
            </div>
          </div>

          <FacilitiesBubbleChart :rows="visibleFacilitiesRows" :size-metric="facilityRankingMetric" />
        </div>
      </template>
    </div>
  </section>
</template>

<script setup>
import { computed, ref } from "vue";

import { postJson } from "../api";
import CourseRiskScatterChart from "./CourseRiskScatterChart.vue";
import DepartmentPerformanceChart from "./DepartmentPerformanceChart.vue";
import FacilitiesBubbleChart from "./FacilitiesBubbleChart.vue";

const expanded = ref(false);
const loading = ref(false);
const loaded = ref(false);
const error = ref("");
const activeInsight = ref("departments");

const departmentRows = ref([]);
const courseRows = ref([]);
const facilityRows = ref([]);
const facilityRoomRows = ref([]);

const selectedDepts = ref([]);
const departmentSearchTerm = ref("");
const riskDepartmentSearchTerm = ref("");
const minEnrollment = ref(240);
const minCourseAverage = ref(60);
const facilityTopN = ref(14);
const facilityRankingMetric = ref("totalSeats");
const selectedFacilityRoomType = ref("");
const maxRiskDepartments = 3;

const insightCards = [
  {
    id: "departments",
    eyebrow: "Course Offering",
    title: "Department Snapshot",
    badge: "Grades",
    description: "Average grade vs. failure rate.",
    idleClass: "border-slate-200 bg-white/80 hover:border-sky-300 hover:bg-sky-50/70",
    activeClass: "border-sky-300 bg-sky-50 shadow-[0_18px_50px_rgba(14,165,233,0.16)]",
    eyebrowClass: "text-sky-700",
    badgeClass: "bg-sky-100 text-sky-700",
  },
  {
    id: "courses",
    eyebrow: "Course Offering",
    title: "Risk Scatter",
    badge: "Outliers",
    description: "Course risk by size and failure rate.",
    idleClass: "border-slate-200 bg-white/80 hover:border-rose-300 hover:bg-rose-50/70",
    activeClass: "border-rose-300 bg-rose-50 shadow-[0_18px_50px_rgba(244,63,94,0.16)]",
    eyebrowClass: "text-rose-700",
    badgeClass: "bg-rose-100 text-rose-700",
  },
  {
    id: "facilities",
    eyebrow: "Facilities",
    title: "Capacity Nebula",
    badge: "Space",
    description: "Building size and room capacity.",
    idleClass: "border-slate-200 bg-white/80 hover:border-emerald-300 hover:bg-emerald-50/70",
    activeClass: "border-emerald-300 bg-emerald-50 shadow-[0_18px_50px_rgba(16,185,129,0.16)]",
    eyebrowClass: "text-emerald-700",
    badgeClass: "bg-emerald-100 text-emerald-700",
  },
];

function normalizeDepartmentRow(row) {
  const totalPass = Number(row.totalPass) || 0;
  const totalFail = Number(row.totalFail) || 0;
  const totalAudit = Number(row.totalAudit) || 0;
  const enrollment = totalPass + totalFail + totalAudit;
  return {
    dept: String(row.dept || "").trim(),
    overallAvg: Number(row.overallAvg) || 0,
    totalPass,
    totalFail,
    totalAudit,
    enrollment,
    failRate: enrollment > 0 ? totalFail / enrollment : 0,
  };
}

function normalizeCourseRow(row) {
  const totalPass = Number(row.totalPass) || 0;
  const totalFail = Number(row.totalFail) || 0;
  const totalAudit = Number(row.totalAudit) || 0;
  const enrollment = totalPass + totalFail + totalAudit;
  return {
    dept: String(row.dept || "").trim(),
    code: String(row.code || "").trim(),
    title: String(row.title || "").trim(),
    overallAvg: Number(row.overallAvg) || 0,
    totalPass,
    totalFail,
    totalAudit,
    enrollment,
    failRate: enrollment > 0 ? totalFail / enrollment : 0,
  };
}

function normalizeFacilityRow(row) {
  return {
    building: String(row.building || "").trim(),
    name: String(row.name || "").trim(),
    address: String(row.address || "").trim(),
    totalSeats: Number(row.totalSeats) || 0,
    roomCount: Number(row.roomCount) || 0,
    topRoomType: "N/A",
    topFurniture: "N/A",
  };
}

function facilityKey(row) {
  return `${String(row.building || "").trim()}::${String(row.name || "").trim()}::${String(row.address || "").trim()}`;
}

function mostCommonFacilityValue(rows, field) {
  const counts = new Map();
  for (const row of rows) {
    const value = String(row[field] || "").trim();
    if (!value) continue;
    counts.set(value, (counts.get(value) || 0) + 1);
  }

  if (counts.size === 0) {
    return "N/A";
  }

  return [...counts.entries()]
    .sort((left, right) => {
      if (right[1] !== left[1]) {
        return right[1] - left[1];
      }
      return left[0].localeCompare(right[0]);
    })[0][0];
}

function facilityRankingValue(row, metric) {
  return Number(row[metric]) || 0;
}

async function loadInsights() {
  loading.value = true;
  error.value = "";

  try {
    const [departmentData, courseData, facilitiesData, facilityRoomData] = await Promise.all([
      postJson("/api/v2/search", {
        kind: "course_offerings",
        query: {
          WHERE: { GT: { year: 1900 } },
          OPTIONS: {
            COLUMNS: ["dept", "overallAvg", "totalPass", "totalFail", "totalAudit"],
          },
          TRANSFORMATIONS: {
            GROUP: ["dept"],
            APPLY: [
              { overallAvg: { AVG: "avg" } },
              { totalPass: { SUM: "pass" } },
              { totalFail: { SUM: "fail" } },
              { totalAudit: { SUM: "audit" } },
            ],
          },
        },
      }),
      postJson("/api/v2/search", {
        kind: "course_offerings",
        query: {
          WHERE: { GT: { year: 1900 } },
          OPTIONS: {
            COLUMNS: ["dept", "code", "title", "overallAvg", "totalPass", "totalFail", "totalAudit"],
          },
          TRANSFORMATIONS: {
            GROUP: ["dept", "code", "title"],
            APPLY: [
              { overallAvg: { AVG: "avg" } },
              { totalPass: { SUM: "pass" } },
              { totalFail: { SUM: "fail" } },
              { totalAudit: { SUM: "audit" } },
            ],
          },
        },
      }),
      postJson("/api/v2/search", {
        kind: "facilities",
        query: {
          WHERE: {},
          OPTIONS: {
            COLUMNS: ["building", "name", "address", "totalSeats", "roomCount"],
          },
          TRANSFORMATIONS: {
            GROUP: ["building", "name", "address"],
            APPLY: [
              { totalSeats: { SUM: "seats" } },
              { roomCount: { COUNT: "number" } },
            ],
          },
        },
      }),
      postJson("/api/v2/search", {
        kind: "facilities",
        query: {
          WHERE: {},
          OPTIONS: {
            COLUMNS: ["building", "name", "address", "type", "furniture"],
          },
        },
      }),
    ]);

    departmentRows.value = Array.isArray(departmentData)
      ? departmentData.map(normalizeDepartmentRow).filter((row) => row.dept)
      : [];
    courseRows.value = Array.isArray(courseData)
      ? courseData.map(normalizeCourseRow).filter((row) => row.dept && row.code && row.title)
      : [];
    const facilityDetailBuckets = new Map();
    if (Array.isArray(facilityRoomData)) {
      facilityRoomRows.value = facilityRoomData.map((row) => ({
        building: String(row.building || "").trim(),
        name: String(row.name || "").trim(),
        address: String(row.address || "").trim(),
        type: String(row.type || "").trim(),
        furniture: String(row.furniture || "").trim(),
      }));
      for (const row of facilityRoomData) {
        const key = facilityKey(row);
        if (!facilityDetailBuckets.has(key)) {
          facilityDetailBuckets.set(key, []);
        }
        facilityDetailBuckets.get(key).push(row);
      }
    } else {
      facilityRoomRows.value = [];
    }

    facilityRows.value = Array.isArray(facilitiesData)
      ? facilitiesData
          .map((row) => {
            const normalized = normalizeFacilityRow(row);
            const details = facilityDetailBuckets.get(facilityKey(normalized)) || [];
            return {
              ...normalized,
              topRoomType: mostCommonFacilityValue(details, "type"),
              topFurniture: mostCommonFacilityValue(details, "furniture"),
            };
          })
          .filter((row) => row.building && row.name)
      : [];

    loaded.value = true;
  } catch (err) {
    const message = err?.body?.message || err?.body?.error || err?.message || "Failed to load insight data from the backend.";
    error.value = `Unable to load insights: ${message}`;
  } finally {
    loading.value = false;
  }
}

async function toggleExpanded() {
  expanded.value = !expanded.value;
  if (expanded.value && !loaded.value && !loading.value) {
    await loadInsights();
  }
}

async function refreshInsights() {
  await loadInsights();
}

function toggleSelectedDept(dept) {
  if (selectedDepts.value.includes(dept)) {
    selectedDepts.value = selectedDepts.value.filter((item) => item !== dept);
    return;
  }
  if (selectedDepts.value.length >= maxRiskDepartments) {
    return;
  }
  selectedDepts.value = [...selectedDepts.value, dept];
}

function clearSelectedDepts() {
  selectedDepts.value = [];
}

function handleDepartmentSelection(dept) {
  toggleSelectedDept(dept);
  riskDepartmentSearchTerm.value = dept;
  activeInsight.value = "courses";
}

function normalizeSearchTerm(value) {
  return String(value || "").trim().toLowerCase();
}

function filterDepartmentsByTerm(departments, term) {
  const normalized = normalizeSearchTerm(term);
  if (!normalized) return departments;
  return departments.filter((dept) => dept.toLowerCase().includes(normalized));
}

const departmentOptions = computed(() =>
  departmentRows.value
    .map((row) => row.dept)
    .filter(Boolean)
    .slice()
    .sort((left, right) => left.localeCompare(right))
);

const snapshotDepartmentMatches = computed(() => filterDepartmentsByTerm(departmentOptions.value, departmentSearchTerm.value));

const riskDepartmentMatches = computed(() => filterDepartmentsByTerm(departmentOptions.value, riskDepartmentSearchTerm.value));

const selectedDeptSummary = computed(() => {
  if (selectedDepts.value.length === 0) return "No departments selected";
  if (selectedDepts.value.length <= maxRiskDepartments) return selectedDepts.value.map((dept) => dept.toUpperCase()).join(", ");
  return `${selectedDepts.value.length} departments selected`;
});

const visibleDepartmentRows = computed(() => {
  if (selectedDepts.value.length === 0) {
    return [];
  }

  return departmentRows.value
    .filter((row) => {
      if (!selectedDepts.value.includes(row.dept)) {
        return false;
      }
      const normalized = normalizeSearchTerm(departmentSearchTerm.value);
      return !normalized || row.dept.toLowerCase().includes(normalized);
    })
    .slice()
    .sort((left, right) => Number(right.overallAvg) - Number(left.overallAvg));
});

const filteredCourseRows = computed(() => {
  if (selectedDepts.value.length === 0) {
    return [];
  }

  const scoped = courseRows.value.filter((row) => {
    if (selectedDepts.value.length > 0 && !selectedDepts.value.includes(row.dept)) return false;
    if (Number(row.enrollment) < minEnrollment.value) return false;
    return Number(row.overallAvg) >= minCourseAverage.value;
  });

  const sorted = scoped.slice().sort((left, right) => {
    const leftRisk = Number(left.failRate) * Math.log10(Math.max(Number(left.enrollment), 1));
    const rightRisk = Number(right.failRate) * Math.log10(Math.max(Number(right.enrollment), 1));
    return rightRisk - leftRisk;
  });

  return sorted.slice(0, selectedDepts.value.length === 0 ? 140 : 120);
});

const facilityRoomTypeOptions = computed(() => {
  const buckets = new Map();

  for (const row of facilityRoomRows.value) {
    const type = String(row.type || "").trim();
    if (!type) continue;
    const current = buckets.get(type) || { type, roomCount: 0, buildings: new Set() };
    current.roomCount += 1;
    current.buildings.add(facilityKey(row));
    buckets.set(type, current);
  }

  const maxRoomCount = Math.max(...[...buckets.values()].map((item) => item.roomCount), 1);

  return [...buckets.values()]
    .map((item) => ({
      type: item.type,
      roomCount: item.roomCount,
      buildingCount: item.buildings.size,
      barWidth: Math.max(18, (item.roomCount / maxRoomCount) * 100),
    }))
    .sort((left, right) => {
      if (right.roomCount !== left.roomCount) {
        return right.roomCount - left.roomCount;
      }
      return left.type.localeCompare(right.type);
    });
});

const selectedFacilityRoomTypeKeys = computed(() => {
  if (!selectedFacilityRoomType.value) {
    return null;
  }

  const keys = new Set();
  for (const row of facilityRoomRows.value) {
    if (String(row.type || "").trim() === selectedFacilityRoomType.value) {
      keys.add(facilityKey(row));
    }
  }
  return keys;
});

const visibleFacilitiesRows = computed(() => {
  return facilityRows.value
    .slice()
    .filter((row) => !selectedFacilityRoomTypeKeys.value || selectedFacilityRoomTypeKeys.value.has(facilityKey(row)))
    .sort((left, right) => facilityRankingValue(right, facilityRankingMetric.value) - facilityRankingValue(left, facilityRankingMetric.value))
    .slice(0, facilityTopN.value);
});
</script>
