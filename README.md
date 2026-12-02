# CampusPilot AI

Your campus. Your tasks. One academic copilot.

A student workspace for assignments, exams, timetables, attendance, calendar events, study tasks and contextual AI advice. Mahi's academic and AI foundation is integrated with Chavi's campus scheduling features; see the ownership and implementation status below.

## Run locally

Requires Node.js **22.18+** and npm. Node 24 LTS is recommended.

```bash
npm install
npm run setup
npm run dev
```

Open **http://localhost:5173** and create your account. No seeded passwords or demo login are included.

The first start creates `backend/.env` with a random JWT secret, starts a persistent local PGlite database on port 55432, applies the checked-in migration and starts both apps. Data survives restarts in `.data/`; do not delete that directory unless you want to reset your local database. PGlite is a development-only PostgreSQL-compatible database. For the shared project database, use PostgreSQL below.

## Enable AI

Edit `backend/.env`, then restart `npm run dev`.

For Gemini:

```dotenv
AI_PROVIDER=gemini
GEMINI_API_KEY=your-own-key
GEMINI_MODEL=gemini-3.5-flash-lite
```

Use a model available to your Google account. Gemini needs an internet connection and an API key. It receives your prompt and your own academic data for contextual advice.

For a downloaded Ollama model:

```dotenv
AI_PROVIDER=ollama
OLLAMA_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen2.5:3b
```

Start Ollama and download the selected model first. The server makes provider calls; API keys are never included in browser code.

With `AI_PROVIDER=none`, chat returns a clearly labeled rule-based deadline summary. The priority/task planner works without an LLM. It is not represented as model-generated AI.

## Working features

- Signup/login, bcrypt password hashes, short-lived JWT access tokens in browser memory.
- HttpOnly refresh cookies, refresh-token rotation and logout revocation.
- Assignment and exam creation, editing, deletion, validation and account isolation.
- Dashboard totals, overdue flags, completion progress and deterministic priorities.
- Chat history and contextual advice through Gemini or Ollama, when configured.
- LangGraph routing for explicit commands such as “Plan my studies for 2 hours”.
- Task breakdown proposals with time budgets; explicit confirmation persists tasks.
- Plan expiration, repeated-confirmation protection and remaining-effort checks.
- Task completion and a responsive React interface.
- Landing and first-run onboarding for timezone and subjects; weekly timetable, subject management and attendance records.
- Personal calendar events, timezone-aware free-slot proposals that avoid classes and commitments, explicit confirmation and rescheduling of study plans.
- Attendance eligibility estimates based on a configurable institutional target; in-app/browser reminders for assignments, exams and confirmed study sessions; academic analytics.
- Optional Google Calendar OAuth with encrypted stored tokens, incremental two-way event sync, and explicit user-triggered local event upload.

The AI task-breakdown planner creates **study tasks**, not calendar events. It excludes overdue deadlines and asks you to update them. The separate Study planner uses timetable and calendar availability to propose schedule blocks, which require confirmation.

## Shared PostgreSQL

Use the included Docker Compose file or an existing PostgreSQL instance:

```bash
docker compose up -d db
```

Set `DATABASE_URL` in `backend/.env` to:

```dotenv
DATABASE_URL=postgresql://campus:campus_local_dev@localhost:5432/campuspilot?schema=public
```

Apply migrations and run:

```bash
cd backend
node --env-file=.env ../node_modules/prisma/build/index.js migrate deploy
cd ..
npm run dev
```

When `DATABASE_URL` targets an external PostgreSQL server, the development launcher uses it instead of starting PGlite. The Docker password is for local development only. Use your own credentials for hosted databases.

## Architecture

React/Vite/TypeScript → `/api/v1` Express routes → authentication/validation → API or agent controllers → services/repositories → Prisma → PostgreSQL.

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for application and proposal-confirmation diagrams, ownership boundaries, and current shared follow-ups.

The project uses the team's extended MVC folder convention: `controllers/api` and `controllers/agent`. Standard **MVCC** means database concurrency control; it is not a folder architecture.

```text
backend/
  prisma/schema.prisma
  prisma/migrations/
  src/
    config/          # Environment validation, Prisma
    controllers/api/ # Auth, academic CRUD, chat
    controllers/agent/ # Proposal and confirmation execution
    services/        # LLM providers
    repositories/    # Academic reads
    algorithms/      # Deterministic priorities and task breakdowns
    middleware/      # Authentication, limits, errors
    routes/
    validators/
    types/
  tests/
frontend/
  src/App.tsx        # Mahi's current views and shell
  src/components/
  src/services/
scripts/dev.mjs      # Local development launcher
docs/INTEGRATION.md
```

## Team responsibilities

| Member | Current ownership |
| --- | --- |
| Mahi Manjari Singh (`techmahibot`) | Auth, assignments, exams, dashboard, tasks, AI advice and planning/confirmation foundation; connected frontend |
| Chavi Makana (`chavimakana47-ops`) | Timetable, subjects, attendance, free-slot scheduling, conflict detection, calendar, reminders, notifications and analytics |

See [`CHAVI_STATUS.md`](CHAVI_STATUS.md) for Chavi's assigned work and the implementation status evidenced by this repository snapshot.

The Chavi-owned feature areas are integrated with the shared app. Socket.IO delivers authenticated in-app reminders in real time, with optional browser push when VAPID keys are configured and the user opts in. Google Calendar OAuth and two-way sync have been validated locally with a test user. The OAuth app remains in testing mode and is not verified for general public access; Google Sign-In is a separate feature and is not implemented. Scheduling, conflict review, and reminder queries have deterministic LangGraph routes. See `docs/INTEGRATION.md` before editing shared schema or routing.

To enable Google Calendar, set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, and a random `GOOGLE_TOKEN_ENCRYPTION_KEY` of at least 32 characters in `backend/.env`. Register the exact callback URI in Google Cloud Console. Users connect from Calendar and choose **Sync next 60 days** to import changes and upload local events.

## Verification

```bash
npm test
npm run build
```

The tests exercise real Express endpoints and Prisma queries against an isolated in-memory PGlite database on loopback port 55439. They verify validation, user isolation, token rotation, persistence across Prisma reconnection, preview/confirm semantics and duplicate-effort prevention. Native PostgreSQL concurrency and live Gemini responses require separate validation. A live Ollama response and the signup → assignment → chat proposal → confirm → saved tasks flow were also verified through the browser.

`npm run build` type-checks both workspaces and produces the Vite frontend bundle. The backend executes TypeScript using Node's built-in type stripping.

## Deployment notes

The local launcher binds to loopback. The production Docker setup serves the frontend and API from one origin; place HTTPS termination and WebSocket forwarding in front of it and persist PostgreSQL data. Refresh cookies use SameSite=Strict. Logout revokes the refresh token; an issued access token remains valid until its 15-minute expiration.

The repository now includes a same-origin Docker production setup and CI workflow. Follow [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) to configure a host, TLS, PostgreSQL persistence, backups, and external provider credentials.

Do not commit `.env`, `.data/`, `node_modules/` or API keys. The single-process rate limiter must be replaced with a shared store before running multiple backend instances.

## Required n8n automation

The project includes a scheduled n8n reminder workflow alongside its LangGraph AI workflow. Import [`n8n/workflows/campuspilot-reminders.json`](n8n/workflows/campuspilot-reminders.json) into n8n and follow [`docs/n8n-workflow.md`](docs/n8n-workflow.md). It checks backend health, generates deadline reminders through a dedicated authenticated endpoint, and records execution counts. Use `npm run n8n:install`, then `npm run n8n:start` for the local demo. Configure the private credential and publish/activate the workflow before relying on its schedule. Local n8n must remain running; Vercel's daily cron provides a fallback.
