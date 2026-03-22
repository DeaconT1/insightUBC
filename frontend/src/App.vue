<template>
  <div class="min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(14,165,233,0.10),_transparent_24%),radial-gradient(circle_at_center_right,_rgba(16,185,129,0.10),_transparent_22%),radial-gradient(circle_at_bottom_left,_rgba(245,158,11,0.08),_transparent_20%),linear-gradient(180deg,#f8fbff_0%,#f4f7fb_48%,#eef7f2_100%)] px-6 py-10">
    <div class="mx-auto max-w-6xl space-y-6">
      <section class="overflow-hidden rounded-[32px] border border-slate-200 bg-[radial-gradient(circle_at_top_left,_rgba(14,165,233,0.12),_transparent_24%),radial-gradient(circle_at_bottom_right,_rgba(16,185,129,0.12),_transparent_22%),linear-gradient(180deg,#ffffff_0%,#f8fafc_100%)] p-6 shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1
              class="text-3xl font-semibold tracking-tight text-slate-900"
              style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
            >
              InsightUBC
            </h1>
            <p class="mt-1 text-sm text-gray-500">Browse course offerings, inspect sections, and explore facilities data from one workspace.</p>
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

        <div class="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div class="rounded-[24px] border border-slate-200 bg-white/85 p-4 shadow-sm">
            <label class="block text-xs text-gray-500">Zip archive</label>
            <input
              ref="archiveInputRef"
              type="file"
              accept=".zip,application/zip"
              class="hidden"
              @change="onArchiveSelected"
            />
            <div class="mt-4 flex min-h-[72px] items-center gap-5">
              <button
                type="button"
                class="shrink-0 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50"
                @click="openArchivePicker"
              >
                Choose File
              </button>
              <div class="min-w-0 pl-4 text-sm text-slate-600">
                <span class="block truncate">{{ selectedArchiveName || "No file chosen" }}</span>
              </div>
            </div>
          </div>

          <div class="p-1">
            <label class="block text-xs text-gray-500">Dataset kind</label>
            <select
              v-model="selectedDatasetKind"
              class="mt-3 w-full rounded-2xl border border-slate-300 bg-white px-4 py-4 text-base font-semibold text-slate-900 shadow-sm outline-none transition focus:border-sky-400 focus:ring-4 focus:ring-sky-100"
            >
              <option value="course_offerings">course_offerings</option>
              <option value="facilities">facilities</option>
            </select>
          </div>

          <div class="rounded-[24px] border border-slate-200 bg-white/85 p-5 text-sm text-gray-700 shadow-sm">
            <div class="flex min-h-[92px] flex-col justify-center gap-3">
              <div class="flex items-center justify-between gap-4">
                <span class="text-slate-500">Kind</span>
                <span class="font-semibold text-slate-900">{{ selectedDatasetKind }}</span>
              </div>
              <div class="flex items-center justify-between gap-4">
                <span class="text-slate-500">Selected file</span>
                <span class="max-w-[60%] truncate font-semibold text-slate-900">{{ selectedArchiveName || "none" }}</span>
              </div>
            </div>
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

          <div
            v-if="uploadJob.status === 'completed' && uploadJob.stats"
            class="mt-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-4"
          >
            <template v-if="uploadJob.kind === 'facilities'">
              <div class="rounded-lg bg-white p-2"><span class="font-medium">Buildings added:</span> {{ uploadJob.stats.buildings_added }}</div>
              <div class="rounded-lg bg-white p-2"><span class="font-medium">Buildings modified:</span> {{ uploadJob.stats.buildings_modified }}</div>
              <div class="rounded-lg bg-white p-2"><span class="font-medium">Rooms added:</span> {{ uploadJob.stats.rooms_added }}</div>
              <div class="rounded-lg bg-white p-2"><span class="font-medium">Rooms modified:</span> {{ uploadJob.stats.rooms_modified }}</div>
            </template>
            <template v-else>
              <div class="rounded-lg bg-white p-2"><span class="font-medium">Courses added:</span> {{ uploadJob.stats.courses_added }}</div>
              <div class="rounded-lg bg-white p-2"><span class="font-medium">Courses modified:</span> {{ uploadJob.stats.courses_modified }}</div>
              <div class="rounded-lg bg-white p-2"><span class="font-medium">Sections added:</span> {{ uploadJob.stats.sections_added }}</div>
              <div class="rounded-lg bg-white p-2"><span class="font-medium">Sections modified:</span> {{ uploadJob.stats.sections_modified }}</div>
            </template>
          </div>
        </div>

        <div v-if="datasetError" class="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {{ datasetError }}
        </div>
      </section>

      <InsightsPanel />

      <section class="rounded-2xl border border-gray-100 bg-white p-3 shadow-sm">
        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            class="rounded-xl px-4 py-2 text-sm font-semibold transition"
            :class="view === 'courses' ? 'bg-slate-950 text-white' : 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50'"
            @click="openCoursesView"
          >
            Courses
          </button>
          <button
            type="button"
            class="rounded-xl px-4 py-2 text-sm font-semibold transition"
            :class="view === 'facilities' ? 'bg-emerald-600 text-white' : 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50'"
            @click="openFacilitiesView"
          >
            Facilities
          </button>
        </div>
      </section>

      <section v-if="view === 'courses'" class="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
        <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2
              class="text-xl font-semibold tracking-tight text-slate-900"
              style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
            >
              All Courses
            </h2>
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

        <div class="overflow-hidden rounded-[32px] border border-slate-200 bg-[radial-gradient(circle_at_top_left,_rgba(14,165,233,0.12),_transparent_28%),linear-gradient(180deg,#ffffff_0%,#f8fafc_100%)] p-5 shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
          <div class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_auto_auto] xl:items-center">
            <div class="max-w-3xl">
              <div class="text-xs font-bold uppercase tracking-[0.26em] text-sky-700">Course Search</div>
              <div
                class="mt-2 text-2xl font-semibold tracking-tight text-slate-900"
                style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
              >
                Filter courses
              </div>
              <p class="mt-2 text-sm leading-6 text-slate-600">Dept, ID, code, and title.</p>
            </div>

            <div class="flex justify-center xl:justify-center">
              <img :src="ubcLogo" alt="UBC logo" class="w-[300px] max-w-full object-contain" />
            </div>

            <div class="rounded-3xl bg-sky-50 px-4 py-3 xl:justify-self-end">
              <div class="text-xs font-bold uppercase tracking-[0.22em] text-sky-700">Current scope</div>
              <div
                class="mt-2 text-lg font-semibold tracking-tight text-slate-900"
                style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
              >
                {{ visibleCourses.length }} / {{ courses.length }}
              </div>
              <div class="text-sm text-slate-600">courses matched</div>
            </div>
          </div>

          <div class="mt-5 grid grid-cols-1 gap-4 xl:grid-cols-4">
            <div class="rounded-[28px] border border-slate-200 bg-white/85 p-4 shadow-sm xl:col-span-2">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <label class="text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Search departments</label>
                <div class="flex flex-wrap gap-2">
                  <button
                    type="button"
                    class="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50"
                    @click="selectAllDepartments"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    class="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                    @click="clearDepartmentSelection"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <input
                v-model.trim="deptKeyword"
                type="text"
                placeholder="Type a department, e.g. cpsc, math, econ"
                class="mt-3 w-full rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium text-slate-700"
              />

              <div class="mt-3 flex max-h-32 flex-wrap gap-2 overflow-y-auto">
                <button
                  v-for="dept in filteredDeptOptions"
                  :key="dept"
                  type="button"
                  class="rounded-full border px-3 py-1.5 text-xs font-semibold transition"
                  :class="courseSearch.depts.includes(dept) ? 'border-sky-500 bg-sky-500 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50'"
                  @click="toggleDepartment(dept)"
                >
                  {{ dept.toUpperCase() }}
                </button>
              </div>

              <div class="mt-3 text-sm font-semibold text-slate-600">Selected: {{ courseSearch.depts.length }} department(s)</div>
            </div>

            <div class="rounded-[28px] border border-slate-200 bg-white/85 p-4 shadow-sm">
              <label class="block text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Course ID</label>
              <input
                v-model.trim="courseSearch.id"
                type="text"
                placeholder="e.g. cpsc310"
                class="mt-3 w-full rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium text-slate-700"
              />

              <label class="mt-4 block text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Code</label>
              <input
                v-model.trim="courseSearch.code"
                type="text"
                placeholder="e.g. 310"
                class="mt-3 w-full rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium text-slate-700"
              />
            </div>

            <div class="rounded-[28px] border border-slate-200 bg-white/85 p-4 shadow-sm">
              <label class="block text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Title Search</label>
              <input
                v-model.trim="courseSearch.title"
                type="text"
                placeholder="e.g. software"
                class="mt-3 w-full rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium text-slate-700"
              />
            </div>
          </div>

        </div>

        <div class="mt-3 text-xs text-gray-500">Matched {{ visibleCourses.length }} / {{ courses.length }} courses</div>

        <div v-if="coursesError" class="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {{ coursesError }}
        </div>

        <div
          ref="courseTableContainerRef"
          class="mt-4 max-h-[68vh] overflow-auto rounded-2xl border border-gray-100 bg-white"
          @scroll="handleCourseTableScroll"
        >
          <table class="min-w-full text-sm">
            <thead class="sticky top-0 z-10 bg-gray-50 text-left text-gray-600">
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
              <tr v-for="course in renderedCourses" :key="course.id" class="hover:bg-gray-50">
                <td class="px-4 py-3 font-bold tracking-wide text-gray-900">{{ formatCourseId(course.id) }}</td>
                <td class="px-4 py-3 font-bold tracking-wide text-gray-900">{{ formatCourseDept(course.dept) }}</td>
                <td class="px-4 py-3">{{ course.code }}</td>
                <td class="px-4 py-3">
                  <div
                    class="text-[1.01rem] font-semibold leading-tight tracking-normal text-slate-900"
                    style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
                  >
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

      <section v-else-if="view === 'facilities'" class="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
        <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2
              class="text-xl font-semibold tracking-tight text-slate-900"
              style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
            >
              Facilities Explorer
            </h2>
            <p class="text-sm text-gray-500">Filter buildings and rooms.</p>
          </div>

          <button
            type="button"
            class="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="facilitiesLoading"
            @click="loadAllFacilities"
          >
            <span v-if="facilitiesLoading" class="inline-flex items-center gap-2">
              <span class="inline-block h-4 w-4 animate-spin rounded-full border-2 border-gray-300 border-t-gray-700"></span>
              Loading
            </span>
            <span v-else>Refresh Facilities</span>
          </button>
        </div>

        <div class="overflow-hidden rounded-[32px] border border-emerald-200 bg-[radial-gradient(circle_at_top_left,_rgba(16,185,129,0.14),_transparent_28%),linear-gradient(180deg,#ffffff_0%,#f0fdf4_100%)] p-5 shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
          <div class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_auto_auto] xl:items-center">
            <div class="max-w-3xl">
              <div class="text-xs font-bold uppercase tracking-[0.26em] text-emerald-700">Facilities Search</div>
              <div
                class="mt-2 text-2xl font-semibold tracking-tight text-slate-900"
                style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
              >
                Filter rooms
              </div>
              <p class="mt-2 text-sm leading-6 text-slate-600">Building, room, type, furniture, address, seats.</p>
            </div>

            <div class="flex justify-center xl:justify-center">
              <img :src="ubcLogo" alt="UBC logo" class="w-[300px] max-w-full object-contain" />
            </div>

            <div class="rounded-3xl bg-emerald-50 px-4 py-3 xl:justify-self-end">
              <div class="text-xs font-bold uppercase tracking-[0.22em] text-emerald-700">Current scope</div>
              <div
                class="mt-2 text-lg font-semibold tracking-tight text-slate-900"
                style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
              >
                {{ visibleFacilities.length }} / {{ facilities.length }}
              </div>
              <div class="text-sm text-slate-600">rooms matched</div>
            </div>
          </div>

          <div class="mt-5 grid grid-cols-1 gap-4 xl:grid-cols-4">
            <div class="rounded-[28px] border border-slate-200 bg-white/85 p-4 shadow-sm xl:col-span-2">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <label class="text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Search buildings</label>
                <div class="flex flex-wrap gap-2">
                  <button
                    type="button"
                    class="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50"
                    @click="selectAllFacilityBuildings"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    class="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                    @click="clearFacilityBuildingSelection"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <input
                v-model.trim="facilityBuildingKeyword"
                type="text"
                placeholder="Type a building code, name, or address"
                class="mt-3 w-full rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium text-slate-700"
              />

              <div class="mt-4 max-h-64 overflow-y-auto pr-1">
                <div class="flex flex-wrap gap-3">
                  <button
                    v-for="building in filteredFacilityBuildingOptions"
                    :key="building.id"
                    type="button"
                    class="rounded-full border px-4 py-2 text-sm font-semibold transition"
                    :title="`${building.id} · ${building.name} · ${building.address}`"
                    :class="facilitySearch.buildings.includes(building.id) ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-emerald-50'"
                    @click="toggleFacilityBuilding(building.id)"
                  >
                    {{ building.id }}
                  </button>
                </div>
              </div>

              <div class="mt-3 text-sm font-semibold text-slate-600">Selected: {{ facilitySearch.buildings.length }} building(s)</div>
            </div>

            <div class="rounded-[28px] border border-slate-200 bg-white/85 p-4 shadow-sm">
              <label class="block text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Building name</label>
              <input
                v-model.trim="facilitySearch.name"
                list="facility-name-options"
                type="text"
                placeholder="e.g. Hugh Dempster"
                class="mt-3 w-full rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium text-slate-700"
              />

              <label class="mt-4 block text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Address</label>
              <input
                v-model.trim="facilitySearch.address"
                list="facility-address-options"
                type="text"
                placeholder="e.g. Agronomy Road"
                class="mt-3 w-full rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium text-slate-700"
              />

              <label class="mt-4 block text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Room number</label>
              <input
                v-model.trim="facilitySearch.number"
                list="facility-room-number-options"
                type="text"
                placeholder="e.g. 110"
                class="mt-3 w-full rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium text-slate-700"
              />
            </div>

            <div class="rounded-[28px] border border-slate-200 bg-white/85 p-4 shadow-sm">
              <label class="block text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Room type</label>
              <input
                v-model.trim="facilitySearch.type"
                list="facility-type-options"
                type="text"
                placeholder="e.g. Small Group"
                class="mt-3 w-full rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium text-slate-700"
              />

              <label class="mt-4 block text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Furniture</label>
              <input
                v-model.trim="facilitySearch.furniture"
                list="facility-furniture-options"
                type="text"
                placeholder="e.g. Tables"
                class="mt-3 w-full rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium text-slate-700"
              />

              <div class="mt-4 grid grid-cols-2 gap-3">
                <div>
                  <label class="block text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Min seats</label>
                  <input
                    v-model.trim="facilitySearch.minSeats"
                    type="number"
                    placeholder="Any"
                    class="mt-3 w-full rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium text-slate-700"
                  />
                </div>
                <div>
                  <label class="block text-xs font-bold uppercase tracking-[0.22em] text-slate-500">Max seats</label>
                  <input
                    v-model.trim="facilitySearch.maxSeats"
                    type="number"
                    placeholder="Any"
                    class="mt-3 w-full rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium text-slate-700"
                  />
                </div>
              </div>
            </div>
          </div>

          <datalist id="facility-name-options">
            <option v-for="option in facilityNameOptions" :key="option" :value="option"></option>
          </datalist>
          <datalist id="facility-address-options">
            <option v-for="option in facilityAddressOptions" :key="option" :value="option"></option>
          </datalist>
          <datalist id="facility-room-number-options">
            <option v-for="option in facilityRoomNumberOptions" :key="option" :value="option"></option>
          </datalist>
          <datalist id="facility-type-options">
            <option v-for="option in facilityTypeOptions" :key="option" :value="option"></option>
          </datalist>
          <datalist id="facility-furniture-options">
            <option v-for="option in facilityFurnitureOptions" :key="option" :value="option"></option>
          </datalist>
        </div>

        <div class="mt-3 text-xs text-gray-500">Matched {{ visibleFacilities.length }} / {{ facilities.length }} rooms</div>

        <div v-if="facilitiesError" class="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {{ facilitiesError }}
        </div>

        <div
          ref="facilityTableContainerRef"
          class="mt-4 max-h-[68vh] overflow-auto rounded-2xl border border-gray-100 bg-white"
          @scroll="handleFacilityTableScroll"
        >
          <table class="w-full min-w-[980px] table-fixed text-sm">
            <thead class="sticky top-0 z-10 bg-gray-50 text-left text-gray-600">
              <tr>
                <th class="w-[84px] px-4 py-3 font-medium">
                  <button type="button" class="hover:text-gray-900" @click="setFacilitySort('building')">Building {{ sortMark(facilitySort, 'building') }}</button>
                </th>
                <th class="w-[240px] px-4 py-3 font-medium">
                  <button type="button" class="hover:text-gray-900" @click="setFacilitySort('name')">Name {{ sortMark(facilitySort, 'name') }}</button>
                </th>
                <th class="w-[72px] px-4 py-3 font-medium">
                  <button type="button" class="hover:text-gray-900" @click="setFacilitySort('number')">Room {{ sortMark(facilitySort, 'number') }}</button>
                </th>
                <th class="w-[72px] px-4 py-3 font-medium">
                  <button type="button" class="hover:text-gray-900" @click="setFacilitySort('seats')">Seats {{ sortMark(facilitySort, 'seats') }}</button>
                </th>
                <th class="w-[160px] px-4 py-3 font-medium">
                  <button type="button" class="hover:text-gray-900" @click="setFacilitySort('type')">Type {{ sortMark(facilitySort, 'type') }}</button>
                </th>
                <th class="w-[220px] px-4 py-3 font-medium">Furniture</th>
                <th class="w-[160px] px-4 py-3 font-medium">Address</th>
                <th class="w-[96px] px-4 py-3 font-medium text-center">Action</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100">
              <tr v-for="room in renderedFacilities" :key="room.id" class="hover:bg-gray-50">
                <td class="px-4 py-3 align-top font-bold tracking-wide text-gray-900">{{ room.building }}</td>
                <td class="px-4 py-3 align-top">
                  <div class="font-semibold leading-7 text-gray-900">{{ room.name }}</div>
                </td>
                <td class="px-4 py-3 align-top font-semibold text-gray-800">{{ room.number }}</td>
                <td class="px-4 py-3 align-top">{{ room.seats }}</td>
                <td class="px-4 py-3 align-top leading-7 break-words">{{ room.type }}</td>
                <td class="px-4 py-3 align-top leading-7 break-words">{{ room.furniture }}</td>
                <td class="px-4 py-3 align-top leading-7 break-words">{{ room.address }}</td>
                <td class="px-4 py-3 align-top text-center whitespace-nowrap">
                  <a
                    v-if="room.href"
                    :href="room.href"
                    target="_blank"
                    rel="noreferrer"
                    class="inline-flex items-center justify-center whitespace-nowrap rounded-xl border border-gray-200 bg-white px-2.5 py-2 text-xs font-semibold text-gray-700 transition hover:bg-gray-50"
                  >
                    Open
                  </a>
                  <span v-else class="text-xs text-gray-400">No link</span>
                </td>
              </tr>
              <tr v-if="visibleFacilities.length === 0">
                <td class="px-4 py-8 text-center text-gray-500" colspan="8">No facilities matched.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-else class="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
        <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2
              class="text-xl font-semibold tracking-tight text-slate-900"
              style="font-family: 'Avenir Next', 'Nunito Sans', 'Trebuchet MS', sans-serif;"
            >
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
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { getJson, postForm, postJson } from "./api";
import InsightsPanel from "./components/InsightsPanel.vue";
import ubcLogo from "./assets/ubc-logo.png";

const view = ref("courses");
const archiveInputRef = ref(null);
const courseTableContainerRef = ref(null);
const facilityTableContainerRef = ref(null);
const COURSE_RENDER_CHUNK = 120;
const FACILITY_RENDER_CHUNK = 120;

const courses = ref([]);
const coursesLoading = ref(false);
const coursesError = ref("");
const coursesLoaded = ref(false);
const courseOverallAvgByKey = ref({});
const courseSort = ref({ key: "id", dir: "asc" });
const courseRenderedCount = ref(COURSE_RENDER_CHUNK);
const courseSearch = ref({
  depts: [],
  id: "",
  code: "",
  title: "",
});
const deptKeyword = ref("");

const facilities = ref([]);
const facilitiesLoading = ref(false);
const facilitiesError = ref("");
const facilitiesLoaded = ref(false);
const facilitySort = ref({ key: "building", dir: "asc" });
const facilityRenderedCount = ref(FACILITY_RENDER_CHUNK);
const facilitySearch = ref({
  buildings: [],
  name: "",
  address: "",
  number: "",
  type: "",
  furniture: "",
  minSeats: "",
  maxSeats: "",
});
const facilityBuildingKeyword = ref("");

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
const selectedDatasetKind = ref("course_offerings");
const datasetBusy = ref(false);
const datasetError = ref("");
const uploadJob = ref(null);
const uploadJobEndpointBase = ref("/api/v1/datasets");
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

const featuredCourseDepartments = ["cpsc", "math", "econ", "chem", "biol", "phys", "stat", "psyc", "apsc", "comm"];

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
    const featured = featuredCourseDepartments
      .map((target) => courseDeptOptions.value.find((dept) => dept.toLowerCase() === target))
      .filter(Boolean);
    const seen = new Set(featured.map((dept) => dept.toLowerCase()));
    const fallback = courseDeptOptions.value.filter((dept) => !seen.has(dept.toLowerCase()));
    return [...featured, ...fallback].slice(0, 10);
  }
  return courseDeptOptions.value.filter((dept) => dept.toLowerCase().includes(keyword)).slice(0, 20);
});

const facilityBuildingOptions = computed(() => {
  const seen = new Set();
  const out = [];
  for (const room of facilities.value.filter((item) => matchesFacilityFilters(item, ["buildings"]))) {
    const id = String(room.building || "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: String(room.name || "").trim(),
      address: String(room.address || "").trim(),
    });
  }
  return out.sort((left, right) => left.id.localeCompare(right.id));
});

const filteredFacilityBuildingOptions = computed(() => {
  const keyword = facilityBuildingKeyword.value.trim().toLowerCase();
  const rows = facilityBuildingOptions.value.filter((building) => {
    if (!keyword) return true;
    return (
      building.id.toLowerCase().includes(keyword) ||
      building.name.toLowerCase().includes(keyword) ||
      building.address.toLowerCase().includes(keyword)
    );
  });
  return rows.slice(0, 24);
});

function uniqueSortedStrings(values) {
  return [...new Set(values.map((value) => String(value || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

const facilityNameOptions = computed(() =>
  uniqueSortedStrings(facilities.value.filter((room) => matchesFacilityFilters(room, ["name"])).map((room) => room.name)).slice(0, 200)
);
const facilityAddressOptions = computed(() =>
  uniqueSortedStrings(facilities.value.filter((room) => matchesFacilityFilters(room, ["address"])).map((room) => room.address)).slice(0, 200)
);
const facilityRoomNumberOptions = computed(() =>
  uniqueSortedStrings(facilities.value.filter((room) => matchesFacilityFilters(room, ["number"])).map((room) => room.number)).slice(0, 200)
);
const facilityTypeOptions = computed(() =>
  uniqueSortedStrings(facilities.value.filter((room) => matchesFacilityFilters(room, ["type"])).map((room) => room.type)).slice(0, 200)
);
const facilityFurnitureOptions = computed(() =>
  uniqueSortedStrings(facilities.value.filter((room) => matchesFacilityFilters(room, ["furniture"])).map((room) => room.furniture)).slice(0, 200)
);

const facilityBuildingSummary = computed(() => {
  const count = facilitySearch.value.buildings.length;
  if (count === 0) {
    return "Choose one or more buildings";
  }
  if (count <= 2) {
    return facilitySearch.value.buildings.join(", ");
  }
  return `${count} buildings selected`;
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

const renderedCourses = computed(() => visibleCourses.value.slice(0, courseRenderedCount.value));

const visibleFacilities = computed(() => {
  let rows = facilities.value.filter((room) => matchesFacilityFilters(room));

  rows = rows.slice().sort((a, b) => compareBySort(a, b, facilitySort.value));
  return rows;
});

const renderedFacilities = computed(() => visibleFacilities.value.slice(0, facilityRenderedCount.value));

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

function parseOptionalNumberInput(value) {
  const raw = String(value ?? "").trim();
  if (raw.length === 0) {
    return null;
  }

  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function matchesFacilityFilters(room, excludedFields = []) {
  const excluded = new Set(excludedFields);
  const selectedBuildings = facilitySearch.value.buildings;
  const nameNeedle = facilitySearch.value.name.trim().toLowerCase();
  const addressNeedle = facilitySearch.value.address.trim().toLowerCase();
  const numberNeedle = facilitySearch.value.number.trim().toLowerCase();
  const typeNeedle = facilitySearch.value.type.trim().toLowerCase();
  const furnitureNeedle = facilitySearch.value.furniture.trim().toLowerCase();
  const minSeats = parseOptionalNumberInput(facilitySearch.value.minSeats);
  const maxSeats = parseOptionalNumberInput(facilitySearch.value.maxSeats);

  if (!excluded.has("buildings") && selectedBuildings.length > 0 && !selectedBuildings.includes(room.building)) {
    return false;
  }
  if (!excluded.has("name") && nameNeedle && !String(room.name || "").toLowerCase().includes(nameNeedle)) {
    return false;
  }
  if (!excluded.has("address") && addressNeedle && !String(room.address || "").toLowerCase().includes(addressNeedle)) {
    return false;
  }
  if (!excluded.has("number") && numberNeedle && !String(room.number || "").toLowerCase().includes(numberNeedle)) {
    return false;
  }
  if (!excluded.has("type") && typeNeedle && !String(room.type || "").toLowerCase().includes(typeNeedle)) {
    return false;
  }
  if (!excluded.has("furniture") && furnitureNeedle && !String(room.furniture || "").toLowerCase().includes(furnitureNeedle)) {
    return false;
  }
  if (!excluded.has("minSeats") && minSeats !== null && Number(room.seats) < minSeats) {
    return false;
  }
  if (!excluded.has("maxSeats") && maxSeats !== null && Number(room.seats) > maxSeats) {
    return false;
  }
  return true;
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

function toggleFacilityBuilding(buildingId) {
  const exists = facilitySearch.value.buildings.includes(buildingId);
  if (exists) {
    facilitySearch.value.buildings = facilitySearch.value.buildings.filter((item) => item !== buildingId);
    return;
  }
  facilitySearch.value.buildings = [...facilitySearch.value.buildings, buildingId];
}

function clearFacilityBuildingSelection() {
  facilitySearch.value.buildings = [];
}

function selectAllFacilityBuildings() {
  facilitySearch.value.buildings = facilityBuildingOptions.value.map((building) => building.id);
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

function setFacilitySort(key) {
  if (facilitySort.value.key === key) {
    facilitySort.value.dir = facilitySort.value.dir === "asc" ? "desc" : "asc";
    return;
  }
  facilitySort.value = { key, dir: "asc" };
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

function openArchivePicker() {
  archiveInputRef.value?.click();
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
      OPTIONS: { COLUMNS: ["dept", "code", "title", "overallAvg"] },
      TRANSFORMATIONS: {
        GROUP: ["dept", "code", "title"],
        APPLY: [{ overallAvg: { AVG: "avg" } }],
      },
    },
  };

  try {
    const rows = await postJson("/api/v2/search", body);
    if (!Array.isArray(rows)) {
      courseOverallAvgByKey.value = {};
      return;
    }

    const next = {};
    for (const row of rows) {
      const key = courseOverallKey(row.dept, row.code);
      const avg = Number(row.overallAvg);
      if (!Number.isFinite(avg)) {
        continue;
      }
      next[key] = avg;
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
    coursesLoaded.value = true;

    await loadCourseOverallAverages();

    if (currentCourse.value) {
      const latest = courses.value.find((c) => c.id === currentCourse.value.id);
      currentCourse.value = latest || currentCourse.value;
    }
  } catch (error) {
    courses.value = [];
    coursesLoaded.value = false;
    courseOverallAvgByKey.value = {};
    coursesError.value = toErrorMessage("Failed to load courses", error);
  } finally {
    coursesLoading.value = false;
  }
}

async function loadAllFacilities() {
  facilitiesLoading.value = true;
  facilitiesError.value = "";

  const body = {
    kind: "facilities",
    query: {
      WHERE: {},
      OPTIONS: {
        COLUMNS: ["building", "name", "address", "number", "seats", "type", "furniture", "href", "lat", "lon"],
      },
    },
  };

  try {
    const rows = await postJson("/api/v2/search", body);
    facilities.value = Array.isArray(rows)
      ? rows.map((row) => ({
          id: `${String(row.building || "").trim()}_${String(row.number || "").trim()}`,
          building: String(row.building || "").trim(),
          name: String(row.name || "").trim(),
          address: String(row.address || "").trim(),
          number: String(row.number || "").trim(),
          seats: Number(row.seats) || 0,
          type: String(row.type || "").trim(),
          furniture: String(row.furniture || "").trim(),
          href: String(row.href || "").trim(),
          lat: Number(row.lat),
          lon: Number(row.lon),
        }))
      : [];
    facilitiesLoaded.value = true;
  } catch (error) {
    facilities.value = [];
    facilitiesLoaded.value = false;
    facilitiesError.value = toErrorMessage("Failed to load facilities", error);
  } finally {
    facilitiesLoading.value = false;
  }
}

function maybeExtendRenderedRows(container, currentCount, totalCount, chunkSize) {
  if (!container) return currentCount;
  const threshold = 120;
  const remaining = container.scrollHeight - container.scrollTop - container.clientHeight;
  if (remaining > threshold) {
    return currentCount;
  }
  return Math.min(currentCount + chunkSize, totalCount);
}

function handleCourseTableScroll(event) {
  const next = maybeExtendRenderedRows(event.currentTarget, courseRenderedCount.value, visibleCourses.value.length, COURSE_RENDER_CHUNK);
  if (next !== courseRenderedCount.value) {
    courseRenderedCount.value = next;
  }
}

function handleFacilityTableScroll(event) {
  const next = maybeExtendRenderedRows(event.currentTarget, facilityRenderedCount.value, visibleFacilities.value.length, FACILITY_RENDER_CHUNK);
  if (next !== facilityRenderedCount.value) {
    facilityRenderedCount.value = next;
  }
}

function openCoursesView() {
  view.value = "courses";
  if (!coursesLoaded.value && !coursesLoading.value) {
    void loadAllCourses();
  }
}

function openFacilitiesView() {
  view.value = "facilities";
  if (!facilitiesLoaded.value && !facilitiesLoading.value) {
    void loadAllFacilities();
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
    const next = await getJson(`${uploadJobEndpointBase.value}/${encodeURIComponent(jobId)}`);
    uploadJob.value = next;

    if (next.status === "completed") {
      clearUploadPolling();
      datasetError.value = "";
      await Promise.all([loadAllCourses(), loadAllFacilities()]);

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
    formData.append("kind", selectedDatasetKind.value);
    formData.append("archive", archiveFile.value);

    const endpoint = selectedDatasetKind.value === "facilities" ? "/api/v2/datasets" : "/api/v1/datasets";
    uploadJobEndpointBase.value = endpoint;
    const created = await postForm(endpoint, formData);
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

watch(
  visibleCourses,
  async (rows) => {
    courseRenderedCount.value = Math.min(COURSE_RENDER_CHUNK, rows.length);
    await nextTick();
    if (courseTableContainerRef.value) {
      courseTableContainerRef.value.scrollTop = 0;
    }
  },
  { immediate: true }
);

watch(
  visibleFacilities,
  async (rows) => {
    facilityRenderedCount.value = Math.min(FACILITY_RENDER_CHUNK, rows.length);
    await nextTick();
    if (facilityTableContainerRef.value) {
      facilityTableContainerRef.value.scrollTop = 0;
    }
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  clearUploadPolling();
});
</script>
