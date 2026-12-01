# CampusPilot AI

Your campus. Your tasks. One academic copilot.

A student workspace for assignments, exams, priorities, study tasks and contextual AI advice. This is Mahi's initial implementation; Chavi's timetable, attendance, calendar and scheduling features are pending integration.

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
GEMINI_MODEL=gemini-2.5-flash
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

Planning creates **study tasks**, not calendar events. It excludes overdue deadlines and asks you to update them. Existing saved sessions count against the source's estimated effort. It does not know timetable availability, detect calendar conflicts or claim to schedule work.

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

Chavi's features are not implemented here. The Mahi-side LangGraph context → priority → orchestrator → planning/advice workflow is implemented. Confirmed execution is a separate explicit action. Chavi’s scheduling/conflict/reminder graph nodes, Google sign-in/calendar synchronization, streaming and production deployment remain pending. Ollama was tested live; Gemini remains unverified with a real key. See `docs/INTEGRATION.md` before editing shared schema or routing.

## Verification

```bash
npm test
npm run build
```

The tests exercise real Express endpoints and Prisma queries against an isolated in-memory PGlite database on loopback port 55439. They verify validation, user isolation, token rotation, persistence across Prisma reconnection, preview/confirm semantics and duplicate-effort prevention. Native PostgreSQL concurrency and live Gemini responses require separate validation. A live Ollama response and the signup → assignment → chat proposal → confirm → saved tasks flow were also verified through the browser.

`npm run build` type-checks both workspaces and produces the Vite frontend bundle. The backend executes TypeScript using Node's built-in type stripping.

## Deployment notes

The local launcher binds to loopback. For deployment, add a production server/static hosting setup, trusted proxy/CORS configuration, managed database, HTTPS and appropriate provider secrets. Refresh cookies currently use SameSite=Strict; keep frontend and API on the same site. Logout revokes the refresh token; an issued access token remains valid until its 15-minute expiration.

Do not commit `.env`, `.data/`, `node_modules/` or API keys. The single-process rate limiter must be replaced with a shared store before running multiple backend instances.
