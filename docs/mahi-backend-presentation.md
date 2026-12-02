# Mahi: backend presentation and demo

## Short presentation script

“CampusPilot brings assignments, exams, tasks, and study planning into one student workspace. Our frontend uses React and TypeScript. The backend uses Express, with Prisma connecting to PostgreSQL hosted on Neon, and the application is deployed on Vercel.

For authentication, passwords are hashed with bcrypt. Login issues a short-lived JWT access token and a refresh token in an HttpOnly cookie. Protected routes derive the student identity from the verified token, so records stay scoped to that account.

The academic assistant uses a LangGraph workflow. It retrieves the signed-in student's academic context, ranks pending assignments, and routes the request to planning, scheduling, conflict checking, reminders, or general advice. General advice can use Gemini; priority calculations and scheduling checks use explicit application rules. Proposed tasks and study sessions require confirmation before they are saved.

n8n handles the scheduled reminder workflow. Every hour it checks the deployed API and calls a dedicated protected endpoint. The backend creates inbox notifications for deadlines in the next 24 hours. Deduplication prevents repeated notifications. The exported n8n JSON is included in the repository. Local hourly automation needs the Mac and n8n process to remain running; a daily Vercel cron provides a fallback.”

## Five-minute demonstration

1. Sign in with a demo account. Show that saved assignments survive a page reload.
2. Create an assignment with a realistic deadline and estimated effort. Show the priority order.
3. Ask the assistant “Explain the Pomodoro technique in three short points.” A successful generative response must show Gemini mode; a rule-based response does not prove Gemini works.
4. Ask “Plan my studies for 2 hours.” Review the proposal, then explicitly confirm it. Show the saved tasks.
5. Show Account settings and study preferences. Explain how the planner uses the time window, selected days, session length, and daily budget.
6. Open the n8n workflow, execute it, and show its execution summary. Zero created reminders can be correct when no eligible records are due or reminders already exist. Never display credential values.

## Code map

| Topic | Repository file |
| --- | --- |
| API composition and health | `backend/src/app.ts` |
| API routes | `backend/src/routes/index.ts` |
| Signup, login, refresh, logout | `backend/src/controllers/api/auth.controller.ts` |
| JWT verification and request guards | `backend/src/middleware/auth.ts` |
| PostgreSQL connection | `backend/src/config/db.ts` |
| Database models | `backend/prisma/schema.prisma` |
| Input validation | `backend/src/validators/academic.ts` |
| Context retrieval and agent routing | `backend/src/agents/orchestrator.agent.ts` |
| Gemini and Ollama calls | `backend/src/services/llm.service.ts` |
| Priority scoring | `backend/src/algorithms/priority.ts` |
| Task proposals and confirmation | `backend/src/services/planning.service.ts` |
| Schedule checks | `backend/src/agents/scheduling.agent.ts` |
| Reminder creation and deduplication | `backend/src/jobs/reminders.ts` |
| Protected n8n handler | `backend/src/jobs/n8n-reminders.ts` |
| Importable automation | `n8n/workflows/campuspilot-reminders.json` |
| Local n8n runner | `scripts/n8n-local.mjs` |
| Calendar integration | `backend/src/controllers/api/google.controller.ts` |

## Questions the examiner may ask

**What is a JWT?** A signed token containing the session's user identifier and expiry. It authenticates API calls; it is not encrypted storage for passwords.

**How long do tokens last?** Access tokens last 15 minutes. Refresh tokens last seven days and rotate when used. Only a SHA-256 hash of the refresh token is stored in the database.

**How are passwords protected?** bcrypt hashing with cost 12; the raw password is never stored.

**How do you prevent one student accessing another student's data?** Authentication middleware verifies the JWT and supplies the user ID. Repository queries and update/delete operations check ownership using that identity.

**Why Prisma and PostgreSQL?** PostgreSQL stores related student records persistently; Prisma provides typed database access and versioned schema migrations. Connection configuration uses `DATABASE_URL`, supplied through environment settings.

**What makes this agentic?** A LangGraph state graph coordinates context retrieval, prioritization, intent routing, and specialized application functions. It has bounded capabilities, and state-changing plans require confirmation. It is not an unrestricted autonomous agent.

**Did you train an AI model?** No. The app calls an existing configured model for general advice. Priority scoring, conflict checks, and reminder eligibility are application algorithms.

**What happens if Gemini is unavailable?** With AI disabled, advice uses a clearly labeled rule-based summary. If Gemini is selected but its request fails, the API reports a provider error; planning and academic record features remain separate.

**What is n8n actually doing?** It orchestrates a schedule/manual trigger, health check, authenticated HTTP request, and execution summary. Reminder eligibility and deduplication live in the backend, not in the exported JSON.

**Why does a second reminder run create zero records?** Each eligible reminder has a unique deduplication key, so retries and overlapping scheduler runs do not create duplicates.

**Is n8n always online?** The current n8n instance runs locally. Its hourly trigger needs a running process and an awake Mac. Vercel's separate daily cron is a fallback, not an hourly replacement.

**Is Google login required?** No. The application uses email/password login. Optional Google Calendar OAuth separately requests calendar access after a signed-in student connects it.

**What should we submit?** Repository link, deployed application link, required n8n workflow JSON, setup documentation, and genuine screenshots or a demo recording. Describe only features that were actually verified.

## Verified production AI test — 2 December 2026

Production uses `AI_PROVIDER=gemini` and `GEMINI_MODEL=gemini-3.5-flash-lite`, with the API key saved only in Vercel's Production environment. The live assistant successfully answered “Explain the Pomodoro technique in three short points.” and labeled the response `CAMPUSPILOT · GEMINI`. The database health endpoint also returned `database: connected` and `ai: gemini`. A health label alone checks configuration; the successful assistant response verifies an actual provider call.

The previous `gemini-2.5-flash` setting returned HTTP 404 for the new project, so the model was explicitly updated. Google documents the stable model at https://aistudio.google.com/docs/models/gemini-3.5-flash-lite. Free-tier quotas still apply; paid billing was not enabled during setup.
