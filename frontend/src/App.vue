<template>
  <div class="dashboard-shell">
    <div class="backdrop-orb orb-copper"></div>
    <div class="backdrop-orb orb-teal"></div>

    <header class="hero-card panel">
      <div class="hero-copy">
        <h1>InsightUBC Signals Studio</h1>
        <p class="hero-text">
          A decision-support dashboard built on top of your backend search API. It surfaces department pressure,
          historical performance, and course-level risk patterns without requiring graders to manually upload data.
        </p>

        <div class="hero-badges">
          <span class="status-pill" :class="connectionPillClass">{{ connectionLabel }}</span>
          <span class="status-pill subtle">Source: <code>/api/v2/search</code></span>
          <span class="status-pill subtle">Insight mode: <code>course_offerings</code></span>
          <span class="status-pill subtle">Synthetic overall rows excluded</span>
        </div>
      </div>

      <div class="hero-side">
        <button class="action-button" :disabled="dashboardLoading || refreshing" @click="refreshDashboard">
          <span v-if="dashboardLoading || refreshing">Refreshing...</span>
          <span v-else>Refresh Insights</span>
        </button>
      </div>
    </header>

    <section v-if="errorMessage" class="panel alert-panel">
      <h2>Backend Connection Problem</h2>
      <p>{{ errorMessage }}</p>
      <p class="alert-hint">
        If your backend is not already seeded, run <code>cd frontend && yarn demo</code> so the UI starts against the
        bundled demo dataset.
      </p>
    </section>

    <section v-if="dashboardLoading" class="panel loading-panel">
      <div class="spinner"></div>
      <div>
        <h2>Loading insights</h2>
        <p>Querying your backend and shaping the dashboard views.</p>
      </div>
    </section>

    <section v-else-if="!hasData" class="panel empty-panel">
      <p class="eyebrow">No queryable rows returned</p>
      <h2>The frontend is ready, but the backend has no course data yet.</h2>
      <p>
        This dashboard only reads from your REST API. To make the page immediately useful for TAs, use the bundled
        demo mode:
      </p>
      <pre><code>cd frontend
yarn demo</code></pre>
      <p>
        That command starts the backend with <code>frontend/demo_data</code> as the data directory, so the charts load
        automatically without manual uploads.
      </p>
    </section>

    <template v-else>
      <section class="summary-grid">
        <article class="summary-card panel">
          <span class="summary-label">Departments Tracked</span>
          <strong>{{ formatInteger(summaryStats.departmentCount) }}</strong>
          <p>Unique departments with non-overall sections in the backend.</p>
        </article>

        <article class="summary-card panel">
          <span class="summary-label">Courses Covered</span>
          <strong>{{ formatInteger(summaryStats.courseCount) }}</strong>
          <p>Distinct course codes represented across all loaded departments.</p>
        </article>

        <article class="summary-card panel">
          <span class="summary-label">Student Volume</span>
          <strong>{{ formatCompact(summaryStats.totalEnrollment) }}</strong>
          <p>Total pass/fail/audit counts rolled up from the backend dataset.</p>
        </article>

        <article class="summary-card panel">
          <span class="summary-label">Highest Pressure Dept</span>
          <strong>{{ topRiskDepartment ? topRiskDepartment.dept.toUpperCase() : "N/A" }}</strong>
          <p v-if="topRiskDepartment">
            {{ formatPercent(topRiskDepartment.failRate) }} fail rate across
            {{ formatCompact(topRiskDepartment.totalEnrollment) }} students.
          </p>
          <p v-else>No department risk signal available yet.</p>
        </article>
      </section>

      <section class="panel control-panel">
        <div class="control-group control-wide">
          <label for="dept-select">Focus Department</label>
          <select id="dept-select" :value="selectedDept" @change="handleDeptSelection($event.target.value)">
            <option v-for="dept in departmentOptions" :key="dept" :value="dept">
              {{ dept.toUpperCase() }}
            </option>
          </select>
          <p class="control-help">Clicking a bubble in the matrix also updates the trend and course views.</p>
        </div>

        <div class="control-group">
          <label for="dept-threshold">Minimum department enrollment</label>
          <input
            id="dept-threshold"
            v-model.number="minDeptEnrollment"
            type="range"
            min="0"
            :max="deptEnrollmentSliderMax"
            step="250"
          />
          <span>{{ formatCompact(minDeptEnrollment) }} students</span>
        </div>

        <div class="control-group">
          <label for="course-threshold">Minimum course enrollment</label>
          <input
            id="course-threshold"
            v-model.number="minCourseEnrollment"
            type="range"
            min="0"
            :max="courseEnrollmentSliderMax"
            step="25"
          />
          <span>{{ formatCompact(minCourseEnrollment) }} students</span>
        </div>

        <div class="control-group">
          <label>Trend metric</label>
          <div class="segmented-control">
            <button
              v-for="metric in trendMetricOptions"
              :key="metric.key"
              :class="{ active: trendMetric === metric.key }"
              @click="trendMetric = metric.key"
            >
              {{ metric.label }}
            </button>
          </div>
        </div>
      </section>

      <section class="panel insight-panel insight-panel-wide">
        <div class="panel-heading">
          <div>
            <p class="insight-kicker">Insight 1</p>
            <h2>Department Opportunity Matrix</h2>
          </div>
          <p class="panel-blurb">
            Departments move right as average grades rise, move upward as fail pressure increases, and grow with
            student volume. This makes high-impact outliers easy to spot.
          </p>
        </div>

        <div class="matrix-layout">
          <div class="chart-stage">
            <svg
              v-if="bubbleChart.points.length"
              class="chart-svg"
              :viewBox="`0 0 ${bubbleChart.width} ${bubbleChart.height}`"
              role="img"
              aria-label="Department opportunity matrix"
            >
              <g class="grid-layer">
                <line
                  v-for="tick in bubbleChart.xTicks"
                  :key="`bx-${tick.value}`"
                  :x1="tick.x"
                  :x2="tick.x"
                  :y1="bubbleChart.margin.top"
                  :y2="bubbleChart.height - bubbleChart.margin.bottom"
                />
                <line
                  v-for="tick in bubbleChart.yTicks"
                  :key="`by-${tick.value}`"
                  :x1="bubbleChart.margin.left"
                  :x2="bubbleChart.width - bubbleChart.margin.right"
                  :y1="tick.y"
                  :y2="tick.y"
                />
              </g>

              <g class="axis-layer">
                <line
                  :x1="bubbleChart.margin.left"
                  :x2="bubbleChart.width - bubbleChart.margin.right"
                  :y1="bubbleChart.height - bubbleChart.margin.bottom"
                  :y2="bubbleChart.height - bubbleChart.margin.bottom"
                />
                <line
                  :x1="bubbleChart.margin.left"
                  :x2="bubbleChart.margin.left"
                  :y1="bubbleChart.margin.top"
                  :y2="bubbleChart.height - bubbleChart.margin.bottom"
                />

                <text
                  v-for="tick in bubbleChart.xTicks"
                  :key="`bxt-${tick.value}`"
                  class="tick-label"
                  :x="tick.x"
                  :y="bubbleChart.height - bubbleChart.margin.bottom + 22"
                  text-anchor="middle"
                >
                  {{ formatDecimal(tick.value) }}
                </text>
                <text
                  v-for="tick in bubbleChart.yTicks"
                  :key="`byt-${tick.value}`"
                  class="tick-label"
                  :x="bubbleChart.margin.left - 12"
                  :y="tick.y + 4"
                  text-anchor="end"
                >
                  {{ formatPercent(tick.value) }}
                </text>

                <text
                  class="axis-title"
                  :x="bubbleChart.width / 2"
                  :y="bubbleChart.height - 10"
                  text-anchor="middle"
                >
                  Average grade
                </text>
                <text
                  class="axis-title"
                  :x="18"
                  :y="bubbleChart.height / 2"
                  text-anchor="middle"
                  :transform="`rotate(-90 18 ${bubbleChart.height / 2})`"
                >
                  Fail rate
                </text>
              </g>

              <g class="point-layer">
                <g
                  v-for="point in bubbleChart.points"
                  :key="point.dept"
                  class="bubble-point"
                  @mouseenter="hoveredDept = point.dept"
                  @mouseleave="hoveredDept = ''"
                  @click="handleDeptSelection(point.dept)"
                >
                  <circle
                    :cx="point.cx"
                    :cy="point.cy"
                    :r="point.r"
                    :fill="point.fill"
                    :class="{
                      selected: selectedDept === point.dept,
                      muted: selectedDept && selectedDept !== point.dept && hoveredDept !== point.dept,
                    }"
                  />
                  <text
                    v-if="point.showLabel"
                    class="bubble-label"
                    :x="point.cx"
                    :y="point.cy - point.r - 10"
                    text-anchor="middle"
                  >
                    {{ point.dept.toUpperCase() }}
                  </text>
                </g>
              </g>
            </svg>

            <div v-else class="chart-empty">Raise or lower the enrollment threshold to reveal departments.</div>
          </div>

          <aside class="side-list">
            <h3>Why this matters</h3>
            <p>
              A dean can quickly spot departments that combine large student volume with unusually high fail pressure,
              which is often where extra TA support or curriculum review has the biggest payoff.
            </p>

            <div v-if="departmentSpotlight" class="spotlight-card">
              <p class="spotlight-label">Hovered or selected department</p>
              <h4>{{ departmentSpotlight.dept.toUpperCase() }}</h4>
              <ul>
                <li>Average grade: {{ formatDecimal(departmentSpotlight.avgGrade) }}</li>
                <li>Fail rate: {{ formatPercent(departmentSpotlight.failRate) }}</li>
                <li>Enrollment: {{ formatInteger(departmentSpotlight.totalEnrollment) }}</li>
                <li>Distinct courses: {{ formatInteger(departmentSpotlight.courseCount) }}</li>
              </ul>
            </div>

            <div class="ranking-list">
              <h4>Highest-pressure departments</h4>
              <button
                v-for="dept in topRiskDepartments"
                :key="dept.dept"
                class="ranking-item"
                @mouseenter="hoveredDept = dept.dept"
                @mouseleave="hoveredDept = ''"
                @click="handleDeptSelection(dept.dept)"
              >
                <span>{{ dept.dept.toUpperCase() }}</span>
                <span>{{ formatPercent(dept.failRate) }}</span>
              </button>
            </div>
          </aside>
        </div>
      </section>

      <section class="insight-grid">
        <article class="panel insight-panel">
          <div class="panel-heading">
            <div>
              <p class="insight-kicker">Insight 2</p>
              <h2>Department Momentum Timeline</h2>
            </div>
            <p class="panel-blurb">
              Tracks the selected department over time so planners can tell whether teaching outcomes are stabilizing,
              improving, or degrading.
            </p>
          </div>

          <div class="trend-chart-wrap">
            <svg
              v-if="trendChart.points.length"
              class="chart-svg"
              :viewBox="`0 0 ${trendChart.width} ${trendChart.height}`"
              role="img"
              aria-label="Department yearly trend line"
            >
              <g class="grid-layer">
                <line
                  v-for="tick in trendChart.yTicks"
                  :key="`ty-${tick.value}`"
                  :x1="trendChart.margin.left"
                  :x2="trendChart.width - trendChart.margin.right"
                  :y1="tick.y"
                  :y2="tick.y"
                />
              </g>

              <g class="axis-layer">
                <line
                  :x1="trendChart.margin.left"
                  :x2="trendChart.width - trendChart.margin.right"
                  :y1="trendChart.height - trendChart.margin.bottom"
                  :y2="trendChart.height - trendChart.margin.bottom"
                />
                <line
                  :x1="trendChart.margin.left"
                  :x2="trendChart.margin.left"
                  :y1="trendChart.margin.top"
                  :y2="trendChart.height - trendChart.margin.bottom"
                />

                <text
                  v-for="tick in trendChart.xTicks"
                  :key="`tx-${tick.value}`"
                  class="tick-label"
                  :x="tick.x"
                  :y="trendChart.height - trendChart.margin.bottom + 22"
                  text-anchor="middle"
                >
                  {{ tick.value }}
                </text>
                <text
                  v-for="tick in trendChart.yTicks"
                  :key="`tyt-${tick.value}`"
                  class="tick-label"
                  :x="trendChart.margin.left - 12"
                  :y="tick.y + 4"
                  text-anchor="end"
                >
                  {{ trendMetricLabel.format(tick.value) }}
                </text>
              </g>

              <path class="trend-area" :d="trendChart.areaPath"></path>
              <path class="trend-line" :d="trendChart.linePath"></path>

              <g
                v-for="point in trendChart.points"
                :key="point.year"
                class="trend-point"
                @mouseenter="hoveredYear = point.year"
                @mouseleave="hoveredYear = null"
              >
                <circle :cx="point.x" :cy="point.y" r="6"></circle>
              </g>
            </svg>

            <div v-else class="chart-empty">No yearly trend is available for this department.</div>
          </div>

          <div v-if="trendSpotlight" class="detail-strip">
            <div>
              <span class="detail-label">Department</span>
              <strong>{{ selectedDept.toUpperCase() }}</strong>
            </div>
            <div>
              <span class="detail-label">Year</span>
              <strong>{{ trendSpotlight.year }}</strong>
            </div>
            <div>
              <span class="detail-label">{{ trendMetricLabel.title }}</span>
              <strong>{{ trendMetricLabel.format(trendSpotlight[trendMetric]) }}</strong>
            </div>
            <div>
              <span class="detail-label">Enrollment</span>
              <strong>{{ formatInteger(trendSpotlight.totalEnrollment) }}</strong>
            </div>
            <div>
              <span class="detail-label">Fail rate</span>
              <strong>{{ formatPercent(trendSpotlight.failRate) }}</strong>
            </div>
          </div>
        </article>

        <article class="panel insight-panel">
          <div class="panel-heading">
            <div>
              <p class="insight-kicker">Insight 3</p>
              <h2>Course Pressure Scatter</h2>
            </div>
            <p class="panel-blurb">
              Each point is a course in the selected department. High-right bubbles are large courses; high-up bubbles
              are harder to pass. The combination highlights where interventions can help the most students.
            </p>
          </div>

          <div class="trend-chart-wrap">
            <svg
              v-if="courseChart.points.length"
              class="chart-svg"
              :viewBox="`0 0 ${courseChart.width} ${courseChart.height}`"
              role="img"
              aria-label="Course pressure scatter plot"
            >
              <g class="grid-layer">
                <line
                  v-for="tick in courseChart.xTicks"
                  :key="`cx-${tick.value}`"
                  :x1="tick.x"
                  :x2="tick.x"
                  :y1="courseChart.margin.top"
                  :y2="courseChart.height - courseChart.margin.bottom"
                />
                <line
                  v-for="tick in courseChart.yTicks"
                  :key="`cy-${tick.value}`"
                  :x1="courseChart.margin.left"
                  :x2="courseChart.width - courseChart.margin.right"
                  :y1="tick.y"
                  :y2="tick.y"
                />
              </g>

              <g class="axis-layer">
                <line
                  :x1="courseChart.margin.left"
                  :x2="courseChart.width - courseChart.margin.right"
                  :y1="courseChart.height - courseChart.margin.bottom"
                  :y2="courseChart.height - courseChart.margin.bottom"
                />
                <line
                  :x1="courseChart.margin.left"
                  :x2="courseChart.margin.left"
                  :y1="courseChart.margin.top"
                  :y2="courseChart.height - courseChart.margin.bottom"
                />

                <text
                  v-for="tick in courseChart.xTicks"
                  :key="`cxt-${tick.value}`"
                  class="tick-label"
                  :x="tick.x"
                  :y="courseChart.height - courseChart.margin.bottom + 22"
                  text-anchor="middle"
                >
                  {{ formatDecimal(tick.value) }}
                </text>
                <text
                  v-for="tick in courseChart.yTicks"
                  :key="`cyt-${tick.value}`"
                  class="tick-label"
                  :x="courseChart.margin.left - 12"
                  :y="tick.y + 4"
                  text-anchor="end"
                >
                  {{ formatPercent(tick.value) }}
                </text>

                <text
                  class="axis-title"
                  :x="courseChart.width / 2"
                  :y="courseChart.height - 10"
                  text-anchor="middle"
                >
                  Average grade
                </text>
                <text
                  class="axis-title"
                  :x="18"
                  :y="courseChart.height / 2"
                  text-anchor="middle"
                  :transform="`rotate(-90 18 ${courseChart.height / 2})`"
                >
                  Fail rate
                </text>
              </g>

              <g class="point-layer">
                <g
                  v-for="point in courseChart.points"
                  :key="point.code"
                  class="bubble-point"
                  @mouseenter="hoveredCourse = point.code"
                  @mouseleave="hoveredCourse = ''"
                >
                  <circle :cx="point.cx" :cy="point.cy" :r="point.r" :fill="point.fill"></circle>
                </g>
              </g>
            </svg>

            <div v-else class="chart-empty">Raise or lower the course enrollment threshold to reveal courses.</div>
          </div>

          <div class="detail-strip detail-strip-stack" v-if="courseSpotlight">
            <div>
              <span class="detail-label">Course</span>
              <strong>{{ selectedDept.toUpperCase() }} {{ courseSpotlight.code }}</strong>
            </div>
            <div>
              <span class="detail-label">Title</span>
              <strong>{{ titleCase(courseSpotlight.title) }}</strong>
            </div>
            <div>
              <span class="detail-label">Average grade</span>
              <strong>{{ formatDecimal(courseSpotlight.avgGrade) }}</strong>
            </div>
            <div>
              <span class="detail-label">Fail rate</span>
              <strong>{{ formatPercent(courseSpotlight.failRate) }}</strong>
            </div>
            <div>
              <span class="detail-label">Enrollment</span>
              <strong>{{ formatInteger(courseSpotlight.totalEnrollment) }}</strong>
            </div>
          </div>

          <div class="ranking-list compact">
            <h4>Courses with the strongest risk signal</h4>
            <div v-if="topRiskCourses.length === 0" class="chart-empty compact">No courses meet the current threshold.</div>
            <div v-else>
              <button
                v-for="course in topRiskCourses"
                :key="course.code"
                class="ranking-item"
                @mouseenter="hoveredCourse = course.code"
                @mouseleave="hoveredCourse = ''"
              >
                <span>{{ course.code }}</span>
                <span>{{ formatPercent(course.failRate) }}</span>
              </button>
            </div>
          </div>
        </article>
      </section>
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { postJson } from "./api";

const departmentRows = ref([]);
const trendRows = ref([]);
const courseRows = ref([]);

const dashboardLoading = ref(true);
const refreshing = ref(false);
const errorMessage = ref("");

const selectedDept = ref("");
const hoveredDept = ref("");
const hoveredYear = ref(null);
const hoveredCourse = ref("");
const trendMetric = ref("avgGrade");

const minDeptEnrollment = ref(4000);
const minCourseEnrollment = ref(150);

const trendMetricOptions = [
  { key: "avgGrade", label: "Average grade", formatter: (value) => formatDecimal(value) },
  { key: "failRate", label: "Fail rate", formatter: (value) => formatPercent(value) },
  { key: "totalEnrollment", label: "Enrollment", formatter: (value) => formatInteger(value) },
];

let detailRequestId = 0;

const hasData = computed(() => departmentRows.value.length > 0);

const connectionLabel = computed(() => {
  if (dashboardLoading.value) return "Backend status: querying";
  if (errorMessage.value) return "Backend status: unavailable";
  if (!hasData.value) return "Backend status: no seeded data";
  return "Backend status: live";
});

const connectionPillClass = computed(() => {
  if (dashboardLoading.value) return "is-loading";
  if (errorMessage.value) return "is-danger";
  if (!hasData.value) return "is-muted";
  return "is-success";
});

const departmentOptions = computed(() =>
  departmentRows.value
    .slice()
    .sort((left, right) => right.totalEnrollment - left.totalEnrollment)
    .map((row) => row.dept)
);

const summaryStats = computed(() => ({
  departmentCount: departmentRows.value.length,
  courseCount: departmentRows.value.reduce((total, row) => total + row.courseCount, 0),
  totalEnrollment: departmentRows.value.reduce((total, row) => total + row.totalEnrollment, 0),
}));

const topRiskDepartment = computed(() =>
  departmentRows.value.slice().sort((left, right) => right.riskScore - left.riskScore)[0] || null
);

const visibleDepartments = computed(() =>
  departmentRows.value
    .filter((row) => row.totalEnrollment >= minDeptEnrollment.value)
    .slice()
    .sort((left, right) => right.totalEnrollment - left.totalEnrollment)
);

const departmentSpotlight = computed(() => {
  return (
    departmentRows.value.find((row) => row.dept === hoveredDept.value) ||
    departmentRows.value.find((row) => row.dept === selectedDept.value) ||
    visibleDepartments.value[0] ||
    null
  );
});

const topRiskDepartments = computed(() =>
  visibleDepartments.value.slice().sort((left, right) => right.riskScore - left.riskScore).slice(0, 6)
);

const trendSpotlight = computed(() => {
  if (!trendRows.value.length) return null;
  return trendRows.value.find((row) => row.year === hoveredYear.value) || trendRows.value[trendRows.value.length - 1];
});

const visibleCourses = computed(() =>
  courseRows.value
    .filter((row) => row.totalEnrollment >= minCourseEnrollment.value)
    .slice()
    .sort((left, right) => right.riskScore - left.riskScore)
);

const courseSpotlight = computed(() => {
  return (
    courseRows.value.find((row) => row.code === hoveredCourse.value) ||
    visibleCourses.value[0] ||
    courseRows.value[0] ||
    null
  );
});

const topRiskCourses = computed(() => visibleCourses.value.slice().sort((left, right) => right.riskScore - left.riskScore).slice(0, 5));

const deptEnrollmentSliderMax = computed(() => {
  const maximum = Math.max(...departmentRows.value.map((row) => row.totalEnrollment), 1000);
  return roundUp(maximum, 1000);
});

const courseEnrollmentSliderMax = computed(() => {
  const maximum = Math.max(...courseRows.value.map((row) => row.totalEnrollment), 250);
  return roundUp(maximum, 250);
});

const trendMetricLabel = computed(() => {
  const metric = trendMetricOptions.find((item) => item.key === trendMetric.value) || trendMetricOptions[0];
  return {
    title: metric.label,
    format: metric.formatter,
  };
});

const bubbleChart = computed(() => buildBubbleChart(visibleDepartments.value, selectedDept.value, hoveredDept.value));
const trendChart = computed(() => buildTrendChart(trendRows.value, trendMetric.value));
const courseChart = computed(() => buildCourseChart(visibleCourses.value));

onMounted(() => {
  void loadDashboard();
});

async function loadDashboard() {
  dashboardLoading.value = true;
  errorMessage.value = "";

  try {
    await loadDepartmentOverview();
  } catch (error) {
    errorMessage.value = formatApiError(error, "Could not query /api/v2/search.");
  } finally {
    dashboardLoading.value = false;
  }
}

async function refreshDashboard() {
  refreshing.value = true;
  errorMessage.value = "";
  try {
    await loadDepartmentOverview();
  } catch (error) {
    errorMessage.value = formatApiError(error, "Refresh failed.");
  } finally {
    refreshing.value = false;
  }
}

async function loadDepartmentOverview() {
  const rows = await searchCourseOfferings({
    WHERE: nonOverallWhere(),
    OPTIONS: {
      COLUMNS: ["dept", "avgGrade", "passTotal", "failTotal", "auditTotal", "courseCount"],
    },
    TRANSFORMATIONS: {
      GROUP: ["dept"],
      APPLY: [
        { avgGrade: { AVG: "avg" } },
        { passTotal: { SUM: "pass" } },
        { failTotal: { SUM: "fail" } },
        { auditTotal: { SUM: "audit" } },
        { courseCount: { COUNT: "code" } },
      ],
    },
  });

  departmentRows.value = rows.map((row) => decorateAggregateRow(row));

  if (!departmentRows.value.length) {
    trendRows.value = [];
    courseRows.value = [];
    selectedDept.value = "";
    return;
  }

  const preferredDept =
    departmentRows.value.find((row) => row.dept === selectedDept.value)?.dept ||
    departmentRows.value.slice().sort((left, right) => right.totalEnrollment - left.totalEnrollment)[0].dept;

  await setSelectedDept(preferredDept);
}

async function setSelectedDept(nextDept) {
  selectedDept.value = nextDept;
  hoveredDept.value = "";

  if (!nextDept) {
    trendRows.value = [];
    courseRows.value = [];
    return;
  }

  const requestId = ++detailRequestId;
  const where = nonOverallWhere([{ IS: { dept: nextDept } }]);

  const [yearlyRows, groupedCourses] = await Promise.all([
    searchCourseOfferings({
      WHERE: where,
      OPTIONS: {
        COLUMNS: ["year", "avgGrade", "passTotal", "failTotal", "auditTotal"],
        ORDER: "year",
      },
      TRANSFORMATIONS: {
        GROUP: ["year"],
        APPLY: [
          { avgGrade: { AVG: "avg" } },
          { passTotal: { SUM: "pass" } },
          { failTotal: { SUM: "fail" } },
          { auditTotal: { SUM: "audit" } },
        ],
      },
    }),
    searchCourseOfferings({
      WHERE: where,
      OPTIONS: {
        COLUMNS: ["code", "title", "avgGrade", "passTotal", "failTotal", "auditTotal"],
        ORDER: "code",
      },
      TRANSFORMATIONS: {
        GROUP: ["code", "title"],
        APPLY: [
          { avgGrade: { AVG: "avg" } },
          { passTotal: { SUM: "pass" } },
          { failTotal: { SUM: "fail" } },
          { auditTotal: { SUM: "audit" } },
        ],
      },
    }),
  ]);

  if (requestId !== detailRequestId) return;

  trendRows.value = yearlyRows.map((row) => decorateAggregateRow(row)).sort((left, right) => left.year - right.year);
  hoveredYear.value = null;

  courseRows.value = groupedCourses
    .map((row) => decorateAggregateRow(row))
    .sort((left, right) => right.riskScore - left.riskScore);
  hoveredCourse.value = "";
}

function handleDeptSelection(nextDept) {
  void setSelectedDept(nextDept).catch((error) => {
    errorMessage.value = formatApiError(error, "Could not update the department detail views.");
  });
}

async function searchCourseOfferings(query) {
  return postJson("/api/v2/search", { kind: "course_offerings", query });
}

function nonOverallWhere(extraFilters = []) {
  const base = { NOT: { EQ: { year: 1900 } } };
  if (!extraFilters.length) return base;
  return { AND: [...extraFilters, base] };
}

function decorateAggregateRow(row) {
  const passTotal = Number(row.passTotal || 0);
  const failTotal = Number(row.failTotal || 0);
  const auditTotal = Number(row.auditTotal || 0);
  const attempted = passTotal + failTotal;
  const totalEnrollment = attempted + auditTotal;
  const failRate = attempted > 0 ? failTotal / attempted : 0;
  const avgGrade = Number(row.avgGrade || 0);
  const riskScore = failRate * Math.log10(totalEnrollment + 10);

  return {
    ...row,
    passTotal,
    failTotal,
    auditTotal,
    totalEnrollment,
    failRate,
    avgGrade,
    riskScore,
    courseCount: Number(row.courseCount || 0),
    year: row.year !== undefined ? Number(row.year) : undefined,
  };
}

function buildBubbleChart(rows, selected, hovered) {
  const width = 920;
  const height = 470;
  const margin = { top: 34, right: 34, bottom: 56, left: 76 };

  if (!rows.length) {
    return { width, height, margin, points: [], xTicks: [], yTicks: [] };
  }

  const xDomain = paddedExtent(rows.map((row) => row.avgGrade), 4);
  const yDomain = paddedExtent(rows.map((row) => row.failRate), 0.03, true);
  const sizeDomain = [Math.min(...rows.map((row) => row.totalEnrollment)), Math.max(...rows.map((row) => row.totalEnrollment))];
  const labeled = new Set(
    rows
      .slice()
      .sort((left, right) => right.riskScore - left.riskScore)
      .slice(0, 5)
      .map((row) => row.dept)
  );

  const points = rows.map((row) => {
    const cx = scaleLinear(row.avgGrade, xDomain[0], xDomain[1], margin.left, width - margin.right);
    const cy = scaleLinear(row.failRate, yDomain[0], yDomain[1], height - margin.bottom, margin.top);
    const r = scaleSqrt(row.totalEnrollment, sizeDomain[0], sizeDomain[1], 12, 38);
    return {
      ...row,
      cx,
      cy,
      r,
      fill: colorForRisk(row.failRate, row.avgGrade),
      showLabel: row.dept === selected || row.dept === hovered || labeled.has(row.dept),
    };
  });

  return {
    width,
    height,
    margin,
    points,
    xTicks: createTicks(xDomain[0], xDomain[1], 5).map((value) => ({
      value,
      x: scaleLinear(value, xDomain[0], xDomain[1], margin.left, width - margin.right),
    })),
    yTicks: createTicks(yDomain[0], yDomain[1], 5).map((value) => ({
      value,
      y: scaleLinear(value, yDomain[0], yDomain[1], height - margin.bottom, margin.top),
    })),
  };
}

function buildTrendChart(rows, metricKey) {
  const width = 760;
  const height = 370;
  const margin = { top: 28, right: 24, bottom: 54, left: 72 };

  if (!rows.length) {
    return { width, height, margin, points: [], xTicks: [], yTicks: [], linePath: "", areaPath: "" };
  }

  const metricValues = rows.map((row) => row[metricKey]);
  const yDomain = paddedExtent(metricValues, metricKey === "failRate" ? 0.03 : metricKey === "totalEnrollment" ? 150 : 2, metricKey === "failRate");
  const years = rows.map((row) => row.year);
  const yearMin = Math.min(...years);
  const yearMax = Math.max(...years);

  const points = rows.map((row) => ({
    ...row,
    x: scaleLinear(row.year, yearMin, yearMax, margin.left, width - margin.right),
    y: scaleLinear(row[metricKey], yDomain[0], yDomain[1], height - margin.bottom, margin.top),
  }));

  const linePath = points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(" ");
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(2)} ${(height - margin.bottom).toFixed(2)} L ${points[0].x.toFixed(2)} ${(height - margin.bottom).toFixed(2)} Z`;

  return {
    width,
    height,
    margin,
    points,
    linePath,
    areaPath,
    xTicks: points.map((point) => ({ value: point.year, x: point.x })),
    yTicks: createTicks(yDomain[0], yDomain[1], 5).map((value) => ({
      value,
      y: scaleLinear(value, yDomain[0], yDomain[1], height - margin.bottom, margin.top),
    })),
  };
}

function buildCourseChart(rows) {
  const width = 760;
  const height = 390;
  const margin = { top: 28, right: 24, bottom: 54, left: 72 };

  if (!rows.length) {
    return { width, height, margin, points: [], xTicks: [], yTicks: [] };
  }

  const xDomain = paddedExtent(rows.map((row) => row.avgGrade), 4);
  const yDomain = paddedExtent(rows.map((row) => row.failRate), 0.04, true);
  const sizeDomain = [Math.min(...rows.map((row) => row.totalEnrollment)), Math.max(...rows.map((row) => row.totalEnrollment))];

  return {
    width,
    height,
    margin,
    points: rows.map((row) => ({
      ...row,
      cx: scaleLinear(row.avgGrade, xDomain[0], xDomain[1], margin.left, width - margin.right),
      cy: scaleLinear(row.failRate, yDomain[0], yDomain[1], height - margin.bottom, margin.top),
      r: scaleSqrt(row.totalEnrollment, sizeDomain[0], sizeDomain[1], 8, 28),
      fill: courseColor(row.failRate, row.totalEnrollment),
    })),
    xTicks: createTicks(xDomain[0], xDomain[1], 5).map((value) => ({
      value,
      x: scaleLinear(value, xDomain[0], xDomain[1], margin.left, width - margin.right),
    })),
    yTicks: createTicks(yDomain[0], yDomain[1], 5).map((value) => ({
      value,
      y: scaleLinear(value, yDomain[0], yDomain[1], height - margin.bottom, margin.top),
    })),
  };
}

function paddedExtent(values, padding, clampZero = false) {
  const min = Math.min(...values);
  const max = Math.max(...values);

  if (min === max) {
    const base = clampZero ? Math.max(0, min - padding) : min - padding;
    return [base, max + padding];
  }

  const lower = clampZero ? Math.max(0, min - padding) : min - padding;
  return [lower, max + padding];
}

function scaleLinear(value, domainMin, domainMax, rangeMin, rangeMax) {
  if (domainMin === domainMax) return (rangeMin + rangeMax) / 2;
  const ratio = (value - domainMin) / (domainMax - domainMin);
  return rangeMin + ratio * (rangeMax - rangeMin);
}

function scaleSqrt(value, domainMin, domainMax, rangeMin, rangeMax) {
  if (domainMin === domainMax) return (rangeMin + rangeMax) / 2;
  const normalized = (value - domainMin) / (domainMax - domainMin);
  return rangeMin + Math.sqrt(Math.max(0, normalized)) * (rangeMax - rangeMin);
}

function createTicks(min, max, count) {
  if (count <= 1) return [min, max];
  const step = (max - min) / (count - 1);
  return Array.from({ length: count }, (_, index) => roundNumber(min + step * index));
}

function roundNumber(value) {
  return Number(value.toFixed(2));
}

function roundUp(value, step) {
  return Math.ceil(value / step) * step;
}

function colorForRisk(failRate, avgGrade) {
  const hue = 195 - failRate * 180 - Math.max(0, avgGrade - 70) * 0.4;
  return `hsl(${Math.max(12, hue)} 72% 52% / 0.82)`;
}

function courseColor(failRate, enrollment) {
  const lightness = Math.max(34, 62 - Math.log10(enrollment + 10) * 8);
  const hue = 178 - failRate * 130;
  return `hsl(${Math.max(10, hue)} 78% ${lightness}% / 0.82)`;
}

function formatApiError(error, fallback) {
  if (!error) return fallback;
  if (error.body?.message) return error.body.message;
  if (error.body?.error) return error.body.error;
  if (typeof error.message === "string") return error.message;
  return fallback;
}

function titleCase(value) {
  if (!value) return "";
  return String(value)
    .split(" ")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function formatCompact(value) {
  return new Intl.NumberFormat("en-CA", { notation: "compact", maximumFractionDigits: 1 }).format(value || 0);
}

function formatInteger(value) {
  return new Intl.NumberFormat("en-CA").format(Math.round(value || 0));
}

function formatDecimal(value) {
  return new Intl.NumberFormat("en-CA", { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(value || 0);
}

function formatPercent(value) {
  return new Intl.NumberFormat("en-CA", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(
    value || 0
  );
}
</script>

<style scoped>
.dashboard-shell {
  position: relative;
  min-height: 100vh;
  padding: 3rem 1.25rem 4rem;
}

.backdrop-orb {
  position: fixed;
  z-index: 0;
  border-radius: 999px;
  filter: blur(18px);
  opacity: 0.22;
  pointer-events: none;
}

.orb-copper {
  top: 2rem;
  right: -8rem;
  width: 22rem;
  height: 22rem;
  background: radial-gradient(circle, rgba(211, 110, 74, 0.85), rgba(211, 110, 74, 0));
}

.orb-teal {
  left: -6rem;
  bottom: 8rem;
  width: 20rem;
  height: 20rem;
  background: radial-gradient(circle, rgba(39, 137, 146, 0.8), rgba(39, 137, 146, 0));
}

.panel {
  position: relative;
  z-index: 1;
  border: 1px solid rgba(21, 37, 55, 0.08);
  border-radius: 28px;
  background:
    linear-gradient(180deg, rgba(255, 253, 248, 0.96), rgba(255, 248, 239, 0.92)),
    rgba(255, 255, 255, 0.75);
  box-shadow: 0 18px 48px rgba(16, 29, 44, 0.08);
  backdrop-filter: blur(12px);
  animation: lift-in 520ms ease both;
}

.hero-card {
  display: grid;
  grid-template-columns: minmax(0, 1.75fr) minmax(240px, 0.8fr);
  gap: 2rem;
  padding: 2.25rem;
}

.eyebrow,
.insight-kicker {
  margin: 0 0 0.55rem;
  color: var(--accent-copper);
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.18em;
  text-transform: uppercase;
}

.hero-card h1,
.panel h2 {
  margin: 0;
  font-family: var(--font-display);
  letter-spacing: -0.03em;
  color: var(--ink-strong);
}

.hero-card h1 {
  font-size: clamp(2.6rem, 5vw, 4.6rem);
  line-height: 0.95;
}

.hero-text,
.panel-blurb,
.hero-note,
.summary-card p,
.spotlight-card ul,
.ranking-list h4,
.control-help,
.alert-panel p,
.empty-panel p,
.loading-panel p {
  color: var(--ink-soft);
}

.hero-text {
  max-width: 58rem;
  margin: 1rem 0 1.2rem;
  font-size: 1.04rem;
  line-height: 1.75;
}

.hero-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
}

.status-pill {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  padding: 0.55rem 0.9rem;
  font-size: 0.84rem;
  font-weight: 700;
  background: rgba(17, 38, 56, 0.08);
  color: var(--ink-strong);
}

.status-pill.subtle {
  font-weight: 600;
}

.status-pill.is-success {
  background: rgba(39, 137, 146, 0.12);
  color: var(--accent-teal-deep);
}

.status-pill.is-loading {
  background: rgba(232, 165, 74, 0.14);
  color: #9d6505;
}

.status-pill.is-danger {
  background: rgba(181, 67, 54, 0.13);
  color: #8f2b22;
}

.status-pill.is-muted {
  background: rgba(93, 107, 122, 0.13);
  color: var(--ink-soft);
}

.hero-side {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 1rem;
}

.action-button,
.ranking-item,
.segmented-control button {
  cursor: pointer;
  transition:
    transform 180ms ease,
    background 180ms ease,
    border-color 180ms ease,
    color 180ms ease;
}

.action-button {
  align-self: flex-start;
  border: none;
  border-radius: 18px;
  padding: 0.95rem 1.2rem;
  font-size: 0.95rem;
  font-weight: 700;
  color: white;
  background: linear-gradient(135deg, var(--accent-teal), var(--accent-copper));
  box-shadow: 0 16px 28px rgba(34, 90, 104, 0.22);
}

.action-button:hover:enabled,
.ranking-item:hover,
.segmented-control button:hover {
  transform: translateY(-1px);
}

.action-button:disabled {
  cursor: wait;
  opacity: 0.68;
}

.hero-note,
.alert-hint,
.control-help,
.chart-empty.compact {
  font-size: 0.92rem;
}

.summary-grid {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1rem;
  margin-top: 1rem;
}

.summary-card {
  padding: 1.35rem 1.25rem;
}

.summary-label,
.detail-label,
.spotlight-label {
  display: block;
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ink-soft);
}

.summary-card strong {
  display: block;
  margin-top: 0.55rem;
  font-size: 2rem;
  line-height: 1.05;
  color: var(--ink-strong);
}

.control-panel,
.insight-panel,
.loading-panel,
.empty-panel,
.alert-panel {
  margin-top: 1rem;
}

.control-panel {
  display: grid;
  grid-template-columns: 2fr 1fr 1fr 1.35fr;
  gap: 1rem;
  padding: 1.25rem;
}

.control-group {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.control-group label,
.ranking-list h4,
.side-list h3 {
  font-size: 0.95rem;
  font-weight: 700;
  color: var(--ink-strong);
}

.control-group select,
.control-group input[type="range"] {
  width: 100%;
}

.control-group select {
  border: 1px solid rgba(18, 33, 48, 0.14);
  border-radius: 14px;
  padding: 0.8rem 0.95rem;
  background: rgba(255, 255, 255, 0.92);
  color: var(--ink-strong);
}

.control-group span {
  font-size: 0.9rem;
  color: var(--ink-soft);
}

.segmented-control {
  display: flex;
  flex-wrap: wrap;
  gap: 0.55rem;
}

.segmented-control button {
  border: 1px solid rgba(18, 33, 48, 0.12);
  border-radius: 999px;
  padding: 0.65rem 0.9rem;
  background: rgba(255, 255, 255, 0.88);
  color: var(--ink-soft);
  font-weight: 700;
}

.segmented-control button.active {
  border-color: rgba(35, 121, 132, 0.35);
  background: rgba(39, 137, 146, 0.12);
  color: var(--accent-teal-deep);
}

.panel-heading {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  align-items: flex-start;
  margin-bottom: 1rem;
}

.panel-heading h2 {
  font-size: clamp(1.6rem, 2.4vw, 2.3rem);
}

.panel-blurb {
  max-width: 30rem;
  margin: 0.3rem 0 0;
  font-size: 0.98rem;
  line-height: 1.65;
}

.insight-panel {
  padding: 1.5rem;
}

.insight-panel-wide {
  padding: 1.5rem;
}

.matrix-layout {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(250px, 0.9fr);
  gap: 1.2rem;
}

.chart-stage,
.trend-chart-wrap {
  border: 1px solid rgba(18, 33, 48, 0.08);
  border-radius: 24px;
  background:
    radial-gradient(circle at top left, rgba(39, 137, 146, 0.08), transparent 36%),
    linear-gradient(180deg, rgba(249, 243, 233, 0.85), rgba(255, 255, 255, 0.9));
  padding: 1rem;
  min-height: 23rem;
}

.chart-svg {
  width: 100%;
  height: auto;
  display: block;
}

.grid-layer line {
  stroke: rgba(18, 33, 48, 0.08);
  stroke-dasharray: 3 5;
}

.axis-layer line {
  stroke: rgba(18, 33, 48, 0.28);
}

.tick-label,
.axis-title,
.bubble-label {
  fill: var(--ink-soft);
  font-size: 13px;
}

.axis-title {
  font-weight: 700;
  letter-spacing: 0.04em;
}

.bubble-label {
  font-weight: 700;
  font-size: 12px;
}

.bubble-point circle,
.trend-point circle {
  stroke: rgba(255, 255, 255, 0.86);
  stroke-width: 2.5;
}

.bubble-point circle {
  transition: opacity 180ms ease, transform 180ms ease, stroke-width 180ms ease;
}

.bubble-point circle.selected {
  stroke: var(--ink-strong);
  stroke-width: 3.5;
}

.bubble-point circle.muted {
  opacity: 0.3;
}

.trend-line {
  fill: none;
  stroke: var(--accent-copper);
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 4;
}

.trend-area {
  fill: rgba(211, 110, 74, 0.16);
  stroke: none;
}

.trend-point circle {
  fill: var(--accent-teal);
}

.side-list,
.ranking-list {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.side-list p,
.spotlight-card ul {
  margin: 0;
  line-height: 1.65;
}

.spotlight-card {
  border: 1px solid rgba(18, 33, 48, 0.08);
  border-radius: 18px;
  padding: 1rem;
  background: rgba(255, 255, 255, 0.74);
}

.spotlight-card h4,
.ranking-list h4 {
  margin: 0.35rem 0 0.55rem;
  color: var(--ink-strong);
}

.spotlight-card ul {
  list-style: none;
  padding: 0;
}

.spotlight-card li {
  margin-bottom: 0.4rem;
}

.ranking-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border: 1px solid rgba(18, 33, 48, 0.08);
  border-radius: 16px;
  padding: 0.75rem 0.9rem;
  background: rgba(255, 255, 255, 0.82);
  color: var(--ink-strong);
  font-weight: 700;
}

.insight-grid {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
  margin-top: 1rem;
}

.detail-strip {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 0.85rem;
  margin-top: 1rem;
  border-top: 1px solid rgba(18, 33, 48, 0.08);
  padding-top: 1rem;
}

.detail-strip-stack {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.detail-strip strong {
  display: block;
  margin-top: 0.35rem;
  color: var(--ink-strong);
}

.chart-empty {
  display: grid;
  place-items: center;
  min-height: 16rem;
  color: var(--ink-soft);
  font-size: 0.96rem;
  text-align: center;
}

.loading-panel,
.empty-panel,
.alert-panel {
  padding: 1.5rem;
}

.loading-panel {
  display: flex;
  gap: 1rem;
  align-items: center;
}

.spinner {
  width: 3rem;
  height: 3rem;
  border-radius: 999px;
  border: 4px solid rgba(39, 137, 146, 0.16);
  border-top-color: var(--accent-teal);
  animation: spin 900ms linear infinite;
}

pre {
  margin: 1rem 0;
  overflow-x: auto;
  border-radius: 18px;
  padding: 1rem 1.15rem;
  background: var(--ink-strong);
  color: #f8f4eb;
}

code {
  padding: 0.1rem 0.3rem;
  border-radius: 8px;
  background: rgba(18, 33, 48, 0.08);
  font-family: "SFMono-Regular", "Consolas", "Liberation Mono", monospace;
  font-size: 0.92em;
}

pre code {
  padding: 0;
  background: transparent;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes lift-in {
  from {
    opacity: 0;
    transform: translateY(16px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (max-width: 1180px) {
  .hero-card,
  .matrix-layout,
  .insight-grid,
  .summary-grid,
  .control-panel {
    grid-template-columns: 1fr;
  }

  .detail-strip,
  .detail-strip-stack {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 720px) {
  .dashboard-shell {
    padding: 1.25rem 0.9rem 2.5rem;
  }

  .hero-card h1 {
    line-height: 1.02;
  }

  .detail-strip,
  .detail-strip-stack {
    grid-template-columns: 1fr;
  }
}
</style>
