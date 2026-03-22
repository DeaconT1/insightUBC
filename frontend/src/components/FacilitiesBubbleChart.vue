<template>
  <div class="space-y-4">
    <div ref="containerRef" class="relative overflow-hidden rounded-[28px] border border-slate-200 bg-white/90 shadow-[0_20px_60px_rgba(15,23,42,0.08)]">
      <svg ref="svgRef" class="block w-full h-auto" role="img" aria-label="Facilities capacity bubble chart"></svg>

      <div
        v-if="tooltip.visible"
        class="pointer-events-none absolute z-20 w-64 rounded-2xl border border-slate-900/10 bg-slate-950 px-3 py-2 text-xs text-white shadow-2xl"
        :style="{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }"
      >
        <div class="font-semibold tracking-wide text-emerald-200">{{ tooltip.title }}</div>
        <div v-for="line in tooltip.lines" :key="line" class="mt-1 text-slate-100">{{ line }}</div>
      </div>
    </div>

    <div v-if="selectedBuilding" class="rounded-3xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-cyan-50 p-4 shadow-sm">
      <div class="text-xs font-semibold uppercase tracking-[0.24em] text-emerald-700">Selected Building</div>
      <div
        class="mt-2 text-2xl font-semibold tracking-tight text-slate-900"
        style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
      >
        {{ selectedBuilding.building }} · {{ selectedBuilding.name }}
      </div>
      <div class="mt-1 text-sm font-medium text-slate-600">{{ selectedBuilding.address }}</div>
      <div class="mt-3 grid grid-cols-1 gap-3 text-sm md:grid-cols-4">
        <div class="rounded-2xl bg-white/90 p-3 shadow-sm">
          <div class="text-xs font-semibold uppercase tracking-[0.22em] text-slate-400">Total Seats</div>
          <div
            class="mt-1 text-2xl font-semibold text-emerald-600"
            style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
          >
            {{ Math.round(Number(selectedBuilding.totalSeats)).toLocaleString() }}
          </div>
        </div>
        <div class="rounded-2xl bg-white/90 p-3 shadow-sm">
          <div class="text-xs font-semibold uppercase tracking-[0.22em] text-slate-400">Room Count</div>
          <div
            class="mt-1 text-2xl font-semibold text-cyan-700"
            style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
          >
            {{ Math.round(Number(selectedBuilding.roomCount)).toLocaleString() }}
          </div>
        </div>
        <div class="rounded-2xl bg-white/90 p-3 shadow-sm">
          <div class="text-xs font-semibold uppercase tracking-[0.22em] text-slate-400">Main Room Type</div>
          <div class="mt-1 text-lg font-semibold leading-snug text-slate-900">{{ selectedBuilding.topRoomType || "N/A" }}</div>
        </div>
        <div class="rounded-2xl bg-white/90 p-3 shadow-sm">
          <div class="text-xs font-semibold uppercase tracking-[0.22em] text-slate-400">Main Furniture</div>
          <div class="mt-1 text-lg font-semibold leading-snug text-slate-900">{{ selectedBuilding.topFurniture || "N/A" }}</div>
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
  sizeMetric: {
    type: String,
    default: "totalSeats",
  },
});

const svgRef = ref(null);
const containerRef = ref(null);
const selectedBuilding = ref(null);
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

function buildingKey(row) {
  return `${row.building}::${row.name}`;
}

function metricLabel(metric) {
  if (metric === "roomCount") {
    return "room count";
  }
  return "total seats";
}

function showTooltip(event, row) {
  const bounds = containerRef.value?.getBoundingClientRect();
  if (!bounds) return;
  tooltip.value = {
    visible: true,
    x: clamp(event.clientX - bounds.left + 16, 12, Math.max(bounds.width - 268, 12)),
    y: clamp(event.clientY - bounds.top - 18, 12, Math.max(bounds.height - 118, 12)),
    title: `${row.building} · ${row.name}`,
    lines: [
      row.address,
      `Total seats: ${Math.round(Number(row.totalSeats)).toLocaleString()}`,
      `Rooms: ${Math.round(Number(row.roomCount)).toLocaleString()}`,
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
  const height = 560;
  svg.attr("viewBox", `0 0 ${width} ${height}`);

  svg.append("rect").attr("width", width).attr("height", height).attr("rx", 28).attr("fill", "#ffffff");

  svg
    .append("text")
    .attr("x", 48)
    .attr("y", 38)
    .attr("fill", "#0f172a")
    .attr("font-size", 24)
    .attr("font-weight", 650)
    .attr("font-family", "'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif")
    .text("Facility Capacity Nebula");

  svg
    .append("text")
    .attr("x", 48)
    .attr("y", 60)
    .attr("fill", "#475569")
    .attr("font-size", 13)
    .text("Bubble size tracks the selected metric while color intensity reflects total seats across buildings.");

  if (rows.length === 0) {
    svg
      .append("text")
      .attr("x", width / 2)
      .attr("y", height / 2)
      .attr("text-anchor", "middle")
      .attr("fill", "#64748b")
      .attr("font-size", 16)
      .text("No facilities data is available yet.");
    return;
  }

  const hierarchy = d3
    .hierarchy({ children: rows })
    .sum((node) => Math.max(1, Number(node[props.sizeMetric]) || 0))
    .sort((left, right) => Number(right.value) - Number(left.value));

  const pack = d3.pack().size([width - 64, height - 124]).padding(12);
  const root = pack(hierarchy);
  const maxSeats = d3.max(rows, (row) => Number(row.totalSeats)) || 1;
  const color = d3.scaleSequential(d3.interpolateYlGnBu).domain([0, maxSeats]);

  const plot = svg.append("g").attr("transform", "translate(32,92)");

  const nodes = plot
    .selectAll("g.node")
    .data(root.leaves())
    .join("g")
    .attr("class", "node")
    .attr("transform", (node) => `translate(${node.x},${node.y})`)
    .style("cursor", "pointer")
    .on("mousemove", (event, node) => showTooltip(event, node.data))
    .on("mouseleave", hideTooltip)
    .on("click", (_event, node) => {
      selectedBuilding.value = node.data;
      render();
    });

  nodes
    .append("circle")
    .attr("r", (node) => node.r)
    .attr("fill", (node) => color(Number(node.data.totalSeats)))
    .attr("fill-opacity", 0.88)
    .attr("stroke", (node) =>
      selectedBuilding.value && buildingKey(selectedBuilding.value) === buildingKey(node.data) ? "#0f172a" : "#ecfeff"
    )
    .attr("stroke-width", (node) =>
      selectedBuilding.value && buildingKey(selectedBuilding.value) === buildingKey(node.data) ? 4 : 2
    );

  nodes
    .append("text")
    .attr("text-anchor", "middle")
    .attr("fill", "#082f49")
    .attr("font-size", (node) => Math.min(18, Math.max(10, node.r / 4.5)))
    .attr("font-weight", 800)
    .selectAll("tspan")
    .data((node) => {
      const lines = [node.data.building];
      if (node.r > 48) {
        lines.push(`${Math.round(Number(node.data[props.sizeMetric])).toLocaleString()}`);
      }
      return lines.map((line, index) => ({ line, index }));
    })
    .join("tspan")
    .attr("x", 0)
    .attr("dy", ({ index }) => (index === 0 ? "0.15em" : "1.2em"))
    .text(({ line }) => line);

  svg
    .append("text")
    .attr("x", width - 52)
    .attr("y", 38)
    .attr("text-anchor", "end")
    .attr("fill", "#0f766e")
    .attr("font-size", 12)
    .attr("font-weight", 700)
    .text(`Bubble size: ${metricLabel(props.sizeMetric)}`);
}

onMounted(render);
watch(
  () => [props.rows, props.sizeMetric],
  () => {
    hideTooltip();
    if (selectedBuilding.value) {
      const next = props.rows.find((row) => buildingKey(row) === buildingKey(selectedBuilding.value));
      selectedBuilding.value = next || null;
    }
    render();
  },
  { deep: true }
);
</script>
