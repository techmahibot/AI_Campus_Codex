# Vercel deployment

Import `techmahibot/AI_Campus_Codex` as **one project**, using the repository root (`./`). The committed `vercel.json` builds the React frontend into `frontend/dist` and deploys the Express backend as a Node HTTP-server function. Enable Fluid Compute for WebSockets.

Do not select only `frontend` as the root: that would deploy the UI without its API. Do not run the local PGlite launcher on Vercel.

## Production environment variables

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Hosted PostgreSQL connection, provisioned by the Neon integration |
| `DATABASE_URL_UNPOOLED` or `DIRECT_URL` | Optional direct connection for Prisma migrations; Neon can provide the unpooled URL |
| `JWT_SECRET` | Independent random value, at least 32 characters |
| `CRON_SECRET` | Another independent random value, at least 32 characters |
| `NODE_ENV` | `production` |
| `AI_PROVIDER` | `none` initially, or `gemini` once its key is added |
| `GEMINI_API_KEY` | Required only for Gemini |
| `GEMINI_MODEL` | A model available to your Google account; default `gemini-2.5-flash` |

The app derives its web origin from Vercel's production/preview domain. For a custom domain, set `WEB_ORIGIN` explicitly to its exact `https://` origin and configure Google redirect URIs to match.

The build generates Prisma Client, checks/builds both workspaces, and applies checked-in migrations **only for production**. A preview requires its own migrated database; do not share production credentials with preview builds.

Local Ollama at `127.0.0.1` cannot be reached from Vercel. With `AI_PROVIDER=none`, the app labels rule-based responses; this does not enable live model chat. Add your Gemini key in Vercel, switch the provider, and redeploy to enable AI advice.

## Routes and notifications

- Frontend assets and `sw.js` are served as static files.
- `/api/*` goes to the backend; SPA routes return `index.html`.
- `/api/server/socket.io` uses WebSocket-only Socket.IO transport. Connections reconnect when a function reaches its duration limit.
- Notifications persist in PostgreSQL. The notifications screen reloads on reconnect and every 30 seconds so clients reconcile changes across separate function instances.
- `/api/cron/reminders` is protected by `CRON_SECRET`; Vercel supplies its Bearer authorization header.
- The default reminder schedule is **daily at 00:00 UTC** to fit the Hobby plan. It does not provide the local server's five-minute background schedule. For more frequent reminders, use a supported schedule/plan or an authorized external scheduler.
- The Vercel entry point never starts a local listener or a permanent interval timer.

Optional Google Calendar and browser-push integrations need their own existing environment variables from `backend/.env.example`; leave them unconfigured until their credentials are ready.

## Verify after deployment

1. Open `/api/health` and confirm HTTP 200 with `database: connected`.
2. Create an account, add an assignment, refresh, and confirm persistence.
3. Confirm a task proposal and inspect saved tasks.
4. Open Notifications and verify authentication, list refresh and reconnect behavior.
5. Enable Gemini only after configuring a valid key and testing an actual response.

A successful static build is not proof of a working database or AI provider. Verify the deployed health/API endpoints before submitting the URL.
