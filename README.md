# InsightUBC

InsightUBC is a full-stack data exploration platform for UBC academic and facilities datasets. It combines a TypeScript/Express backend, a Vue/D3 frontend, and file-backed persistence so users can upload zip datasets, browse normalized records, run structured searches, and inspect interactive visual insights from one workspace.

## What the project does

- Uploads and processes two dataset kinds: `course_offerings` and `facilities`
- Tracks dataset ingestion as async upload jobs with status and summary stats
- Exposes REST APIs for datasets, search, courses, sections, buildings, and rooms
- Supports structured query execution over normalized in-memory rows
- Provides an interactive frontend for course browsing, facilities exploration, and insight charts
- Persists application data locally so the server can be restarted without losing state

## Highlights

- Course exploration:
  browse courses, inspect sections, and query academic performance data
- Facilities exploration:
  inspect buildings, room inventories, seat capacity, and room metadata
- Analytics UI:
  compare departments, spot high-risk courses, and analyze building capacity visually
- Layered backend design:
  routes, controllers, services, repositories, storage, and domain modules are separated for maintainability

## Tech stack

- Backend: TypeScript, Node.js, Express
- Frontend: Vue 3, Vite, Tailwind CSS, D3
- Testing: Mocha, Chai, Supertest, NYC
- Data processing: JSZip, Parse5
- Persistence: local disk-backed storage

## Architecture

The backend is organized into a layered structure:

- `routes/`: HTTP endpoints and request wiring
- `controllers/`: request validation and response shaping
- `services/`: application logic for datasets, search, courses, sections, and buildings
- `repositories/`: persistence helpers for upload jobs
- `storage/`: file-backed storage and data schema
- `domain/`: validation, parsing, and query execution logic

At startup, the server hydrates in-memory services from disk, syncs normalized course and facilities data, and serves the frontend from `frontend/dist` when a production build exists.

## Repository structure

```text
.
|-- src/                 # Express app, services, routes, controllers, storage
|-- test/                # Unit and integration tests
|-- frontend/            # Vue frontend and chart components
|-- c3-design.md         # Design notes for the refactored dataset slice
|-- package.json         # Backend scripts and dependencies
`-- README.md
```

## Core features

### 1. Dataset ingestion

The app accepts zip archives and creates upload jobs that move through `processing`, `completed`, or `failed` states.

- `course_offerings` uploads summarize files, courses, and sections processed
- `facilities` uploads summarize buildings and rooms added or modified

### 2. Search and query execution

The search API validates a structured query payload, executes it against normalized rows, and enforces a maximum result size of 5000 rows.

### 3. Resource APIs

The backend also exposes CRUD-style endpoints for:

- courses
- sections within a course
- buildings
- rooms within a building

### 4. Interactive insights

The frontend includes three analysis views:

- Department Performance Snapshot
- Course Risk Constellation
- Facility Capacity Nebula

These views are built on top of the same backend dataset and search flows used by the resource APIs.

## Getting started

### Prerequisites

- Node.js `>= 24 < 25`
- Yarn `1.22.x`

### Install dependencies

From the repository root:

```bash
yarn install
```

Install frontend dependencies:

```bash
cd frontend
yarn install
cd ..
```

## Running the project

### Start the backend

From the repository root:

```bash
yarn start
```

Default runtime configuration:

- `PORT=4321`
- `DATA_DIR=./data`

You can override them when starting the server:

```bash
PORT=5000 DATA_DIR=./local-data yarn start
```

### Start the frontend in development

In a second terminal:

```bash
cd frontend
yarn dev
```

### Run the packaged demo flow

The frontend includes demo datasets and a helper script that starts the backend with demo data, waits for the API, and launches the Vite app:

```bash
cd frontend
yarn demo
```

## Building and testing

### Backend

```bash
yarn build
yarn test
yarn cover
```

Useful maintenance commands:

```bash
yarn prettier:check
yarn prettier:fix
yarn lint:check
yarn lint:fix
```

### Frontend

```bash
cd frontend
yarn build
yarn preview
```

## API overview

Base URL in local development:

```text
http://localhost:4321
```

### Health

- `GET /api`

### Dataset APIs

- `POST /api/v1/datasets`
- `GET /api/v1/datasets/:id`
- `POST /api/v2/datasets`
- `GET /api/v2/datasets/:id`

Version support:

- `v1` accepts `course_offerings`
- `v2` accepts `course_offerings` and `facilities`

Upload requests use multipart form data with:

- `archive`: zip file
- `kind`: dataset kind

### Search APIs

- `POST /api/v1/search`
- `POST /api/v2/search`

Version support:

- `v1` searches `course_offerings`
- `v2` searches `course_offerings` and `facilities`

### Courses and sections

- `GET /api/v1/courses`
- `GET /api/v1/courses/:course`
- `PUT /api/v1/courses/:course`
- `DELETE /api/v1/courses/:course`
- `GET /api/v1/courses/:course/sections`
- `GET /api/v1/courses/:course/sections/:section`
- `PUT /api/v1/courses/:course/sections/:section`
- `DELETE /api/v1/courses/:course/sections/:section`

### Buildings and rooms

- `GET /api/v2/buildings`
- `GET /api/v2/buildings/:building`
- `PUT /api/v2/buildings/:building`
- `DELETE /api/v2/buildings/:building`
- `GET /api/v2/buildings/:building/rooms`
- `GET /api/v2/buildings/:building/rooms/:room`
- `PUT /api/v2/buildings/:building/rooms/:room`
- `DELETE /api/v2/buildings/:building/rooms/:room`

## Example workflow

1. Start the backend with `yarn start`
2. Start the frontend with `cd frontend && yarn dev`
3. Upload a `course_offerings` or `facilities` zip archive
4. Wait for the upload job to complete
5. Browse courses or buildings, or open the insights panel to explore the data visually

## Notes

- The project originated as a UBC CPSC 310 course project and was extended into a more complete full-stack application.
- The current root README is intended for developers and collaborators who want to run, inspect, or extend the system locally.

## License

Licensing terms are specified in [LICENSE](LICENSE).
