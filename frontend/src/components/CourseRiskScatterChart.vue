<template>
  <div class="space-y-4">
    <div ref="containerRef" class="relative overflow-hidden rounded-[28px] border border-slate-200 bg-white/90 shadow-[0_20px_60px_rgba(15,23,42,0.08)]">
      <svg ref="svgRef" class="block w-full h-auto" role="img" aria-label="Course risk scatter plot"></svg>

      <div
        v-if="tooltip.visible"
        class="pointer-events-none absolute z-20 w-64 rounded-2xl border border-slate-900/10 bg-slate-950 px-3 py-2 text-xs text-white shadow-2xl"
        :style="{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }"
      >
        <div class="font-semibold tracking-wide text-amber-200">{{ tooltip.title }}</div>
        <div v-for="line in tooltip.lines" :key="line" class="mt-1 text-slate-100">{{ line }}</div>
      </div>
    </div>

    <div v-if="selectedCourse" class="rounded-3xl border border-amber-200 bg-gradient-to-br from-amber-50 via-white to-rose-50 p-4 shadow-sm">
      <div class="text-xs font-semibold uppercase tracking-[0.24em] text-amber-700">Selected Course</div>
      <div
        class="mt-2 text-2xl font-semibold tracking-tight text-slate-900"
        style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
      >
        {{ selectedCourse.dept.toUpperCase() }} {{ selectedCourse.code }}
      </div>
      <div class="mt-1 text-sm font-medium text-slate-600">{{ selectedCourse.title }}</div>
      <div class="mt-3 grid grid-cols-1 gap-3 text-sm md:grid-cols-3">
        <div class="rounded-2xl bg-white/90 p-3 shadow-sm">
          <div class="text-xs font-semibold uppercase tracking-[0.22em] text-slate-400">Average Grade</div>
          <div
            class="mt-1 text-2xl font-semibold text-sky-600"
            style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
          >
            {{ Number(selectedCourse.overallAvg).toFixed(2) }}
          </div>
        </div>
        <div class="rounded-2xl bg-white/90 p-3 shadow-sm">
          <div class="text-xs font-semibold uppercase tracking-[0.22em] text-slate-400">Failure Rate</div>
          <div
            class="mt-1 text-2xl font-semibold text-rose-600"
            style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
          >
            {{ (Number(selectedCourse.failRate) * 100).toFixed(2) }}%
          </div>
        </div>
        <div class="rounded-2xl bg-white/90 p-3 shadow-sm">
          <div class="text-xs font-semibold uppercase tracking-[0.22em] text-slate-400">Enrollment Proxy</div>
          <div
            class="mt-1 text-2xl font-semibold text-slate-900"
            style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
          >
            {{ Math.round(Number(selectedCourse.enrollment)).toLocaleString() }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import * as d3 from "d3";
import { onMounted, ref, watch } from "vue";

const props = defineProps({
  rows: {
    type: Array,
    default: () => [],
  },
});

const svgRef = ref(null);
const containerRef = ref(null);
const selectedCourse = ref(null);
const tooltip = ref({
  visible: false,
  x: 0,
  y: 0,
  title: "",
  lines: [],
});

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function courseKey(row) {
  return `${row.dept}::${row.code}::${row.title}`;
}

function showTooltip(event, row) {
  const bounds = containerRef.value?.getBoundingClientRect();
  if (!bounds) return;
  tooltip.value = {
    visible: true,
    x: clamp(event.clientX - bounds.left + 16, 12, Math.max(bounds.width - 268, 12)),
    y: clamp(event.clientY - bounds.top - 18, 12, Math.max(bounds.height - 122, 12)),
    title: `${row.dept.toUpperCase()} ${row.code}`,
    lines: [
      row.title,
      `Avg grade: ${Number(row.overallAvg).toFixed(2)}`,
      `Failure rate: ${(Number(row.failRate) * 100).toFixed(2)}%`,
      `Enrollment proxy: ${Math.round(Number(row.enrollment)).toLocaleString()}`,
    ],
  };
}

function hideTooltip() {
  tooltip.value.visible = false;
}

function render() {
  const svgNode = svgRef.value;
  if (!svgNode) return;

  const svg = d3.select(svgNode);
  svg.selectAll("*").remove();

  const rows = Array.isArray(props.rows) ? props.rows : [];
  const width = 980;
  const height = 540;
  const margin = { top: 86, right: 38, bottom: 64, left: 72 };
  svg.attr("viewBox", `0 0 ${width} ${height}`);

  svg.append("rect").attr("width", width).attr("height", height).attr("rx", 28).attr("fill", "#ffffff");

  svg
    .append("text")
    .attr("x", margin.left)
    .attr("y", 38)
    .attr("fill", "#0f172a")
    .attr("font-size", 24)
    .attr("font-weight", 650)
    .attr("font-family", "'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif")
    .text("Course Risk Constellation");

  svg
    .append("text")
    .attr("x", margin.left)
    .attr("y", 60)
    .attr("fill", "#475569")
    .attr("font-size", 13)
    .text("Higher bubbles and warmer colors indicate courses whose failure patterns deserve closer attention.");

  if (rows.length === 0) {
    svg
      .append("text")
      .attr("x", width / 2)
      .attr("y", height / 2)
      .attr("text-anchor", "middle")
      .attr("fill", "#64748b")
      .attr("font-size", 16)
      .text("No course risk data matches the current filters.");
    return;
  }

  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const plot = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);
  const departments = [...new Set(rows.map((row) => String(row.dept || "").trim()).filter(Boolean))];

  const x = d3
    .scaleLinear()
    .domain(d3.extent(rows, (row) => Number(row.overallAvg)))
    .nice()
    .range([0, plotWidth]);

  const y = d3
    .scaleLinear()
    .domain([0, Math.max(12, d3.max(rows, (row) => Number(row.failRate) * 100) || 0)])
    .nice()
    .range([plotHeight, 0]);

  const radius = d3
    .scaleSqrt()
    .domain([0, d3.max(rows, (row) => Number(row.enrollment)) || 1])
    .range([5, 32]);

  const color = d3
    .scaleOrdinal()
    .domain(departments)
    .range(["#f43f5e", "#0ea5e9", "#10b981"]);

  plot
    .append("g")
    .attr("transform", `translate(0,${plotHeight})`)
    .call(d3.axisBottom(x).ticks(7))
    .call((group) => group.selectAll("text").attr("fill", "#475569").attr("font-size", 12))
    .call((group) => group.selectAll("line").attr("stroke", "#cbd5e1"))
    .call((group) => group.select(".domain").attr("stroke", "#94a3b8"));

  plot
    .append("g")
    .call(d3.axisLeft(y).ticks(6).tickFormat((value) => `${value}%`))
    .call((group) => group.selectAll("text").attr("fill", "#475569").attr("font-size", 12))
    .call((group) => group.selectAll("line").attr("stroke", "#cbd5e1"))
    .call((group) => group.select(".domain").remove());

  plot
    .append("g")
    .attr("stroke", "#e2e8f0")
    .attr("stroke-dasharray", "5 8")
    .selectAll("line.horizontal-grid")
    .data(y.ticks(6))
    .join("line")
    .attr("x1", 0)
    .attr("x2", plotWidth)
    .attr("y1", (tick) => y(tick))
    .attr("y2", (tick) => y(tick));

  plot
    .append("text")
    .attr("x", plotWidth / 2)
    .attr("y", plotHeight + 48)
    .attr("fill", "#475569")
    .attr("font-size", 13)
    .attr("font-weight", 700)
    .attr("text-anchor", "middle")
    .text("Average grade");

  plot
    .append("text")
    .attr("transform", "rotate(-90)")
    .attr("x", -plotHeight / 2)
    .attr("y", -48)
    .attr("fill", "#475569")
    .attr("font-size", 13)
    .attr("font-weight", 700)
    .attr("text-anchor", "middle")
    .text("Failure rate");

  plot
    .append("g")
    .selectAll("circle")
    .data(rows, (row) => courseKey(row))
    .join("circle")
    .attr("cx", (row) => x(Number(row.overallAvg)))
    .attr("cy", (row) => y(Number(row.failRate) * 100))
    .attr("r", (row) => radius(Number(row.enrollment)))
    .attr("fill", (row) => color(String(row.dept || "").trim()))
    .attr("fill-opacity", 0.82)
    .attr("stroke", (row) => (selectedCourse.value && courseKey(selectedCourse.value) === courseKey(row) ? "#0f172a" : "#ffffff"))
    .attr("stroke-width", (row) => (selectedCourse.value && courseKey(selectedCourse.value) === courseKey(row) ? 3 : 1.5))
    .style("cursor", "pointer")
    .on("mousemove", (event, row) => showTooltip(event, row))
    .on("mouseleave", hideTooltip)
    .on("click", (_event, row) => {
      selectedCourse.value = row;
      render();
    });

  const maxEnrollment = d3.max(rows, (row) => Number(row.enrollment)) || 0;
  const legend = svg.append("g").attr("transform", `translate(${width - 250},28)`);
  departments.forEach((dept, index) => {
    const group = legend.append("g").attr("transform", `translate(0,${index * 22})`);
    group.append("circle").attr("r", 7).attr("cx", 8).attr("cy", 8).attr("fill", color(dept));
    group
      .append("text")
      .attr("x", 24)
      .attr("y", 12)
      .attr("fill", "#334155")
      .attr("font-size", 11)
      .attr("font-weight", 600)
      .text(String(dept || "").toUpperCase());
  });

  svg
    .append("text")
    .attr("x", width - 250)
    .attr("y", 28 + departments.length * 22 + 14)
    .attr("fill", "#64748b")
    .attr("font-size", 11)
    .text(`Largest bubble proxy: ${Math.round(maxEnrollment).toLocaleString()} students`);
}

onMounted(render);
watch(
  () => props.rows,
  () => {
    hideTooltip();
    if (selectedCourse.value) {
      const next = props.rows.find((row) => courseKey(row) === courseKey(selectedCourse.value));
      selectedCourse.value = next || null;
    }
    render();
  },
  { deep: true }
);
</script>
