# C3 Design Document

## Declared Graded Area
Our graded area is `v2/datasets`.

We chose this area because it is an important vertical slice of the system and had clear opportunities to improve maintainability without changing external behaviour.

## Architecture Overview
Our refactored `v2/datasets` area now follows a clearer layered design:

- `routes` define endpoints and middleware
- `controllers` handle HTTP concerns
- `services` handle dataset logic and orchestration
- `repositories` isolate persistence concerns
- `storage` handles raw file-backed persistence
- `domain` modules contain parsing and helper logic

This makes the dataset flow easier to test, reason about, and extend.

## Design Decisions

### 1. How services access repositories
We chose dependency injection with simple local wiring.

`DatasetService` now uses `UploadJobRepository` instead of calling storage methods directly.

Tradeoff:
This is cleaner than direct storage access, but our wiring is still not fully centralized.

### 2. How validation is structured
We use middleware for request parsing and controller/service validation for resource-specific rules.

We chose this because HTTP validation and dataset-processing rules belong in different layers.

Tradeoff:
Validation is cleaner than before, but still split across layers.

### 3. How domain errors are represented
We use custom application errors, mainly through `HttpError`.

We chose this because it works well with Express and helped preserve existing behaviour during refactoring.

Tradeoff:
Some errors are still shaped with HTTP concerns earlier than a pure domain model would prefer.

### 4. How modules are organized
We use a hybrid feature-first structure.

Dataset-related logic is grouped by feature, while shared storage and domain helpers remain in shared modules.

Tradeoff:
The structure is clearer, but not every feature area has been refactored equally yet.

## Request Flow
For `POST /api/v2/datasets`:

Route  
-> upload middleware  
-> datasets controller  
-> `DatasetService`  
-> dataset-specific service such as `FacilitiesIngestService`  
-> repository / storage

For `GET /api/v2/datasets/:id`:

Route  
-> datasets controller  
-> `DatasetService`  
-> `UploadJobRepository`  
-> storage

## Before vs After Example
One refactor we are proud of is extracting facilities upload logic out of `DatasetService` into `FacilitiesIngestService`.

Before:
`DatasetService` handled both upload job management and facilities-specific processing.

After:
`DatasetService` focuses on orchestration, while `FacilitiesIngestService` handles facilities processing.

This improved SRP, reduced responsibility overload, and made the facilities flow easier to test.

Commit diff:
[Add GitHub commit link here]

## Remaining Technical Debt
- `DatasetService` still branches on dataset kind
- upload validation is still split across layers
- async upload error handling is still somewhat broad
- course upload processing could be extracted further in the future
