# Production deployment

The repository includes a single-origin Docker setup: Express serves the built React app, the REST API, and Socket.IO from one host, with PostgreSQL as a separate container. Keeping one public origin lets the existing refresh-cookie and realtime flows work without cross-site cookie settings.

## Configure and start

Use Docker Compose on a host with a persistent disk for PostgreSQL. Before starting, create a deployment environment file outside version control with:

```dotenv
POSTGRES_PASSWORD=<long URL-safe random value>
JWT_SECRET=<random value of at least 32 characters>
WEB_ORIGIN=https://your-campus-pilot-domain.example
PORT=4000
AI_PROVIDER=none
```

For Gemini advice, set `AI_PROVIDER=gemini`, `GEMINI_API_KEY`, and optionally `GEMINI_MODEL`. Google Calendar additionally needs `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, an exact `GOOGLE_REDIRECT_URI` ending in `/api/v1/integrations/google/callback`, and a random `GOOGLE_TOKEN_ENCRYPTION_KEY` of at least 32 characters. Do not commit the environment file or secrets.

Browser push notifications additionally need `PUSH_VAPID_PUBLIC_KEY`, `PUSH_VAPID_PRIVATE_KEY`, `PUSH_SUBSCRIPTION_ENCRYPTION_KEY` (at least 32 characters), and `PUSH_VAPID_SUBJECT`. Generate the VAPID pair with `npx web-push generate-vapid-keys`; use an operator contact such as `mailto:you@example.com` for the subject. Users enable browser permission from the Notifications page.

Build and start the app:

```bash
docker compose --env-file .env.production -f docker-compose.production.yml up -d --build
```

The app waits for PostgreSQL health, runs `prisma migrate deploy`, and serves the frontend/API on port 4000. Put an HTTPS reverse proxy or managed TLS endpoint in front of it. The proxy must forward WebSocket upgrades for `/socket.io/`. Configure `WEB_ORIGIN` to the public HTTPS origin. Check `/api/health` after deployment and inspect logs with:

```bash
docker compose --env-file .env.production -f docker-compose.production.yml logs -f app
```

For upgrades, keep the PostgreSQL volume and run the same Compose command after pulling the new source. Back up the database volume with PostgreSQL tooling before schema changes. Do not use `docker compose down -v` unless you intend to delete production data.

## CI

The GitHub Actions workflow runs `npm ci`, generates Prisma Client, runs the backend tests against isolated PGlite, and builds both workspaces on pushes and pull requests. Deployment itself is intentionally not automated: attach the repository to your chosen host and configure the secrets and persistent database there.

## Checks still requiring an external account

- Register the public Google OAuth callback URI and complete connect/sync with a real Google account.
- Configure a public domain, HTTPS, PostgreSQL persistence, backups, and production secrets on the hosting provider.
- Run the browser walkthrough through the public HTTPS endpoint after deployment.

## Dependency security status

Express, Zod, and Vite were upgraded to patched releases, and Prisma Client/CLI were upgraded to Prisma 7 with the PostgreSQL driver adapter. `npm audit` still reports a high-severity issue in `effect` 3.20.0, which Prisma 7.10.1 pins through `@prisma/config`. npm's suggested fix downgrades Prisma to an incompatible major version, so this remains open until Prisma publishes an updated config dependency; recheck before public deployment.
