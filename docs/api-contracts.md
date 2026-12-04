# NEC Elite Platform — API Contracts

Base URL: `/api/v1`

## Envelope Formats
- **Single Resource**: `{ "success": true, "data": { ... } }`
- **Paginated Collection**: `{ "success": true, "data": [...], "pagination": { "page": 1, "limit": 20, "totalRecords": 100, "totalPages": 5, "nextCursor": null } }`
- **Error**: `{ "success": false, "error": { "code": "FORBIDDEN", "message": "...", "details": [...] } }`

## Auth (`/api/v1/auth`)
- `POST /login` — Email/password login; returns access token + user + sets `HttpOnly` refresh cookie (and returns `refreshToken` for mobile `SecureStore`).
- `POST /refresh` — Rotates refresh token atomically (`SELECT ... FOR UPDATE`).
- `POST /logout` — Revokes refresh token and clears cookie.
- `GET /me` — Current authenticated user context.

## Admin (`/api/v1/admin`) — Role: `ADMIN`
- `GET /dashboard`, `GET /topics`, `GET /reports`
- `GET/POST /departments`, `GET/POST/PATCH /batches`, `PUT /batches/:id/coordinators`
- `GET/POST/PATCH /coordinators`
- `GET/POST/PATCH/DELETE /students` (search, filter, sort, pagination `limit <= 100`)
- `GET/PUT /calendar/holidays`, `GET/POST/PATCH /timetable`, `POST /activities`, `GET /schedule-history`
- `POST /questions/generate`, `GET /questions`, `PATCH /questions/:id/review` *(no manual question creation endpoint)*
- `POST /contests/generate` *(enforces 2 Medium + 2 Hard)*, `GET /contests`, `PATCH /contests/:id/review`, `POST /contests/:id/publish`
- `POST /notifications`, `GET /audit-logs`

## Coordinator (`/api/v1/coordinator`) — Role: `COORDINATOR` (Assigned Batches Only)
- `GET /dashboard`, `GET /batches`
- `GET/POST/PATCH /students` (enforces `assertBatchScope`)
- `GET/PUT /calendar/holidays`, `GET/POST/PATCH /timetable`, `POST /activities`, `GET /schedule-history`
- `POST /notifications`, `GET /reports`

## Excel Imports (`/api/v1/imports`) — Roles: `ADMIN`, `COORDINATOR`
- `POST /students/stage` — Multipart `.xlsx/.xls/.csv` staging (preserves leading zeros).
- `POST /students/:importBatchId/preview` — Sheet/column mapping, validation summary, duplicate/existing/invalid reporting.
- `POST /students/:importBatchId/commit` — Transactional commit of valid rows (`FOR UPDATE` lock).

## Student (`/api/v1/student`) — Role: `STUDENT`
- `GET /dashboard`, `GET /roadmap`, `POST /activities/:activityId/complete`
- `GET /contests`, `GET /contests/:contestId` *(excludes reference solution & hidden test cases)*
- `GET /contests/:contestId/leaderboard`
- `POST /submissions` *(Judge0 isolated evaluation)*, `GET /submissions`, `GET /submissions/:submissionId`
- `GET /analytics/topics`, `GET /practice/ai`, `GET/PATCH /profile`

## Notifications (`/api/v1/notifications`)
- `GET /`, `GET /unread-count`, `PATCH /:id/read`, `POST /read-all`
