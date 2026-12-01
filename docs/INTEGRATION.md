# Integration contract for Chavi

Use one Express app, one Prisma schema, one authenticated user context and the shared React shell.

## Authentication

All academic routes are under `/api/v1`. Send `Authorization: Bearer <accessToken>`. Auth middleware sets `req.userId`; never accept a user ID from the request body as an authorization decision. Filter reads and writes by the authenticated user.

Browser features should use `api()` in `frontend/src/services/api.ts`, which handles token renewal. Configure the Vite proxy rather than putting secrets in the frontend.

## Existing endpoints

| Method | Route | Purpose |
| --- | --- | --- |
| POST | `/auth/signup`, `/auth/login` | `{name?, email, password}` → user and access token; refresh cookie |
| POST | `/auth/refresh`, `/auth/logout` | Renew or revoke refresh session |
| GET | `/auth/me` | Signed-in user |
| GET | `/dashboard` | Assignments, exams, tasks, priorities, statistics |
| GET, POST | `/assignments` | List/create academic work |
| PATCH, DELETE | `/assignments/:id` | Edit/complete/delete owned assignment |
| GET, POST | `/exams` | List/create exams |
| PATCH, DELETE | `/exams/:id` | Edit/delete owned exam |
| GET | `/tasks` | Saved study tasks |
| PATCH | `/tasks/:id` | `{completed: boolean}` |
| GET, POST | `/chat` | Recent messages or `{message}` → `{reply, mode}` |
| POST | `/plans` | `{availableMinutes: 30..480}` → proposal, tasks, notice |
| POST | `/plans/:id/confirm` | Idempotently save the user's task breakdown |

`GET /api/health` checks database connectivity. Unknown routes return JSON 404; validation errors return 400. All dates travel as ISO 8601 with a timezone; frontend forms convert local values to UTC.

## Source data for scheduling

Assignments expose `id`, `title`, `subject`, `dueAt`, `estimatedMinutes`, `priority`, `completed`. Exams expose `startsAt`, `preparationMinutes`, `subject`, `syllabus`. Priority scores come from `backend/src/algorithms/priority.ts`.

Saved tasks have `minutes`, `dueAt`, `completed`, `sourceId`, `sourceKind`, `proposalId`, `userId`. They do **not** have a scheduled start/end time. Return a schedule proposal using actual availability before adding calendar mutations.

Suggested scheduling boundary, to be implemented by Chavi:

```typescript
type SchedulingRequest = {
  userId: string; // trusted server context
  taskIds: string[];
  timezone: string;
  windowStart: string;
  windowEnd: string;
};
type ProposedSession = {
  taskId: string;
  start: string;
  end: string;
};
```

Validate ownership, future time ranges, duration totals and conflicts server-side. Obtain explicit confirmation before scheduling or changing an external calendar. Never let an LLM supply arbitrary database operations or a trusted user ID.

## Shared files

Coordinate changes to `backend/prisma/schema.prisma`, routes, `frontend/src/App.tsx` and global CSS. Add feature controllers/services and views instead of another server. Append a new migration; do not edit the existing initial migration after sharing it. The local dev launcher applies migrations once in filename order. Native PostgreSQL uses `prisma migrate deploy`.

## Current limits

No timetable, attendance, calendar, reminder job or free-slot scheduler is implemented. Chat uses a LangGraph workflow: context retrieval → priority scoring → constrained explicit-command routing → planning or advice. “Plan my studies for 2 hours” creates a reviewable proposal returned in `proposal`; free-form advice calls the configured provider. `trace` shows the visited nodes. Confirmation always uses the explicit `/plans/:id/confirm` route. Chat never dispatches arbitrary database writes. The seven-agent workflow still needs Chavi’s scheduling/conflict/reminder nodes.
