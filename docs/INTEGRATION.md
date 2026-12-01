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
| POST | `/onboarding` | Save timezone and starter subjects |
| GET, POST | `/subjects` | List/create owned subjects |
| PATCH, DELETE | `/subjects/:id` | Edit/delete an owned subject |
| GET, POST | `/timetable` | List weekly classes/create a class entry |
| DELETE | `/timetable/:id` | Remove an owned weekly class |
| GET, POST | `/attendance` | List or upsert attendance by class/date |
| GET, POST | `/calendar/events` | List or create personal calendar events |
| DELETE | `/calendar/events/:id` | Remove an owned calendar event |
| POST | `/study-plans/proposals` | Propose free slots for tasks, or a replacement schedule with `replacementForId` |
| POST | `/study-plans/:id/confirm` | Recheck conflicts and confirm; replacing a plan retires its old sessions |
| DELETE | `/study-plans/:id` | Discard an unconfirmed proposal |
| GET | `/analytics?attendanceTarget=75` | Attendance eligibility estimate, assignments and study summaries; target accepts 1–100 |
| GET | `/notifications` | List in-app reminders |
| PATCH | `/notifications/:id/read` | Mark an owned reminder read |
| GET | `/notifications/push/status` | Read browser push configuration and account subscription status |
| POST, DELETE | `/notifications/push/subscriptions` | Register or remove this account's browser subscription |
| GET | `/integrations/google/status` | Read Google Calendar connection status |
| POST | `/integrations/google/connect` | Create a Google OAuth authorization URL |
| POST | `/integrations/google/sync` | Import Google changes and upload local events in a date range after explicit action |

`GET /api/health` checks database connectivity. Unknown routes return JSON 404; validation errors return 400. All dates travel as ISO 8601 with a timezone; frontend forms convert local values to UTC.

## Source data for scheduling

Assignments expose `id`, `title`, `subject`, `dueAt`, `estimatedMinutes`, `priority`, `completed`. Exams expose `startsAt`, `preparationMinutes`, `subject`, `syllabus`. Priority scores come from `backend/src/algorithms/priority.ts`. Attendance eligibility is an estimate from recorded, non-excused classes and a user-selected threshold; institutions set their own policy.

Saved tasks have `minutes`, `dueAt`, `completed`, `sourceId`, `sourceKind`, `proposalId`, `userId`. Confirmed scheduled blocks are stored as `StudySession` records related to `StudyPlan`; the task records remain the source of estimated effort. Proposals use recurring timetable entries, local calendar events and confirmed study sessions as busy periods. Confirm again after rechecking for changes before marking a plan confirmed.

Scheduling boundary:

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

The timetable and attendance are recurring weekly class records, not imported institutional schedules. Attendance must be recorded by the student; there is no automated campus feed. Study proposals schedule the full task effort into 30-minute-grid free slots between 08:00 and 22:00 in the requested timezone, splitting effort into blocks of up to 90 minutes. They do not make bookings outside CampusPilot. In-app reminders are generated while the backend is running and appear in the notification inbox. Authenticated Socket.IO sends new reminders to that user's connected notification screen. Browser push is available when VAPID keys are configured and each user opts in; email reminders are not implemented.

Google Calendar uses OAuth scopes for account identity and event access. Tokens are encrypted at rest using `GOOGLE_TOKEN_ENCRYPTION_KEY`. When the user presses Sync, the app imports Google event creates, edits, and deletions using incremental sync tokens, then uploads unsynced local `CalendarEvent` records in the selected date range. Deleting a linked event in the app deletes it from Google as well. Timetable entries and study sessions are not synced. Configure the OAuth client and callback in `backend/.env` before live use.

Chat uses a LangGraph workflow: context retrieval → priority scoring → constrained explicit-command routing → planning, schedule review, conflict review, reminder summary, or advice. “Plan my studies for 2 hours” creates a reviewable task proposal; free-form advice calls the configured provider. Scheduling, conflict, and reminder requests use deterministic read-only nodes. `trace` shows the visited nodes. Confirmation always uses the explicit `/plans/:id/confirm` or `/study-plans/:id/confirm` route. Chat never dispatches arbitrary database writes.
