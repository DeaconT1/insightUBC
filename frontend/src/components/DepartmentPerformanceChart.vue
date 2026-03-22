<template>
  <div ref="containerRef" class="relative overflow-hidden rounded-[28px] border border-slate-200 bg-white/90 shadow-[0_20px_60px_rgba(15,23,42,0.08)]">
    <svg ref="svgRef" class="block w-full h-auto" role="img" aria-label="Department performance chart"></svg>

    <div
      v-if="tooltip.visible"
      class="pointer-events-none absolute z-20 w-56 rounded-2xl border border-slate-900/10 bg-slate-950 px-3 py-2 text-xs text-white shadow-2xl"
      :style="{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }"
    >
      <div class="font-semibold tracking-wide text-sky-200">{{ tooltip.title }}</div>
      <div v-for="line in tooltip.lines" :key="line" class="mt-1 text-slate-100">{{ line }}</div>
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
  activeDepts: {
    type: Array,
    default: () => [],
  },
});

const emit = defineEmits(["select-dept"]);

const svgRef = ref(null);
const containerRef = ref(null);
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

function showTooltip(event, row, label, value) {
  const bounds = containerRef.value?.getBoundingClientRect();
  if (!bounds) return;

  tooltip.value = {
    visible: true,
    x: clamp(event.clientX - bounds.left + 16, 12, Math.max(bounds.width - 236, 12)),
    y: clamp(event.clientY - bounds.top - 18, 12, Math.max(bounds.height - 112, 12)),
    title: row.dept.toUpperCase(),
    lines: [
      `${label}: ${value}`,
      `Avg grade: ${Number(row.overallAvg).toFixed(2)}`,
      `Failure rate: ${(Number(row.failRate) * 100).toFixed(2)}%`,
      `Enrollment: ${Math.round(Number(row.enrollment)).toLocaleString()}`,
    ],
  };
}

function hideTooltip() {
  tooltip.value.visible = false;
}

function isSelected(row) {
  return Array.isArray(props.activeDepts) && props.activeDepts.includes(row.dept);
}

function render() {
  const svgNode = svgRef.value;
  if (!svgNode) return;

  const svg = d3.select(svgNode);
  svg.selectAll("*").remove();

  const rows = Array.isArray(props.rows) ? props.rows : [];
  const width = 980;
  const height = 500;
  const margin = { top: 84, right: 36, bottom: 88, left: 68 };
  svg.attr("viewBox", `0 0 ${width} ${height}`);

  svg.append("rect").attr("width", width).attr("height", height).attr("rx", 28).attr("fill", "#ffffff");

  svg
    .append("text")
    .attr("x", margin.left)
    .attr("y", 38)
    .attr("fill", "#0f172a")
    .attr("font-size", 24)
    .attr("font-weight", 800)
    .text("Department Performance Snapshot");

  svg
    .append("text")
    .attr("x", margin.left)
    .attr("y", 60)
    .attr("fill", "#475569")
    .attr("font-size", 13)
    .text("Compare average grades against failure rates. Click a department to focus the risk scatter plot.");

  if (rows.length === 0) {
    svg
      .append("text")
      .attr("x", width / 2)
      .attr("y", height / 2)
      .attr("text-anchor", "middle")
      .attr("fill", "#64748b")
      .attr("font-size", 16)
      .text("No course insight data is available yet.");
    return;
  }

  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const plot = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);

  const x = d3
    .scaleBand()
    .domain(rows.map((row) => row.dept))
    .range([0, plotWidth])
    .padding(0.22);

  const y = d3.scaleLinear().domain([0, 100]).nice().range([plotHeight, 0]);

  plot
    .append("g")
    .call(d3.axisLeft(y).ticks(5).tickFormat((value) => `${value}`))
    .call((group) => group.selectAll("text").attr("fill", "#475569").attr("font-size", 12))
    .call((group) => group.selectAll("line").attr("stroke", "#cbd5e1"))
    .call((group) => group.select(".domain").remove());

  plot
    .append("g")
    .attr("stroke", "#e2e8f0")
    .attr("stroke-dasharray", "4 8")
    .selectAll("line")
    .data(y.ticks(5))
    .join("line")
    .attr("x1", 0)
    .attr("x2", plotWidth)
    .attr("y1", (tick) => y(tick))
    .attr("y2", (tick) => y(tick));

  const xAxis = plot.append("g").attr("transform", `translate(0,${plotHeight})`).call(d3.axisBottom(x));
  xAxis.selectAll("text").attr("fill", "#334155").attr("font-size", 12).attr("font-weight", 700);
  xAxis.selectAll("line").attr("stroke", "#94a3b8");
  xAxis.select(".domain").attr("stroke", "#94a3b8");

  const legend = svg.append("g").attr("transform", `translate(${width - 276},34)`);
  [
    { label: "Average grade", color: "#0ea5e9" },
    { label: "Failure rate", color: "#f97316" },
  ].forEach((item, index) => {
    const row = legend.append("g").attr("transform", `translate(${index * 122},0)`);
    row.append("rect").attr("width", 14).attr("height", 14).attr("rx", 4).attr("fill", item.color);
    row
      .append("text")
      .attr("x", 22)
      .attr("y", 11)
      .attr("fill", "#334155")
      .attr("font-size", 12)
      .attr("font-weight", 600)
      .text(item.label);
  });

  const clusters = plot
    .selectAll(".dept-cluster")
    .data(rows)
    .join("g")
    .attr("class", "dept-cluster")
    .attr("transform", (row) => `translate(${x(row.dept)},0)`)
    .style("cursor", "pointer")
    .on("click", (_event, row) => emit("select-dept", row.dept));

  const barWidth = x.bandwidth() / 2 - 6;
  const metrics = [
    {
      key: "overallAvg",
      label: "Average grade",
      color: "#0ea5e9",
      formatter: (value) => Number(value).toFixed(2),
      offset: 0,
    },
    {
      key: "failRate",
      label: "Failure rate",
      color: "#f97316",
      formatter: (value) => `${(Number(value) * 100).toFixed(2)}%`,
      offset: barWidth + 12,
    },
  ];

  metrics.forEach((metric) => {
    clusters
      .append("rect")
      .attr("x", metric.offset)
      .attr("y", (row) => y(metric.key === "failRate" ? Number(row[metric.key]) * 100 : Number(row[metric.key])))
      .attr("width", barWidth)
      .attr("height", (row) => plotHeight - y(metric.key === "failRate" ? Number(row[metric.key]) * 100 : Number(row[metric.key])))
      .attr("rx", 16)
      .attr("fill", metric.color)
      .attr("fill-opacity", (row) => {
        if (props.activeDepts.length === 0) return 0.88;
        if (isSelected(row)) return 0.98;
        return 0.32;
      })
      .attr("stroke", (row) => {
        if (!isSelected(row)) return "transparent";
        return metric.color === "#0ea5e9" ? "#0369a1" : "#ea580c";
      })
      .attr("stroke-width", (row) => (isSelected(row) ? 2.5 : 0))
      .on("mousemove", (event, row) =>
        showTooltip(
          event,
          row,
          metric.label,
          metric.formatter(metric.key === "failRate" ? Number(row[metric.key]) : Number(row[metric.key]))
        )
      )
      .on("mouseleave", hideTooltip);
  });
}

onMounted(render);
watch(
  () => [props.rows, props.activeDepts],
  () => {
    hideTooltip();
    render();
  },
  { deep: true }
);
</script>
