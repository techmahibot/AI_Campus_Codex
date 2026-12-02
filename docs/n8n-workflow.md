# CampusPilot: required n8n workflow

## What n8n does

`n8n/workflows/campuspilot-reminders.json` is the importable submission workflow. It runs every hour in Asia/Kolkata or through a manual trigger, checks the deployed backend health, calls the dedicated authenticated reminder endpoint, and records a summary of created and skipped reminders. LangGraph still handles the academic assistant; n8n handles scheduled orchestration.

The backend generates inbox reminders for incomplete assignments, upcoming exams, and confirmed study sessions in the next 24 hours. Deduplication prevents duplicate reminders during retries or overlapping fallback runs. Notifications remain account scoped. The endpoint returns counts only, with no student records or database credentials sent to n8n. Browser push is only attempted if already configured and individually enabled; no email delivery is added.

## Local installation and startup

From the repository root:

```bash
npm run n8n:install
npm run n8n:start
```

The separate installation pins n8n 2.49.9 and Node 24.13.0. It does not add n8n to the frontend/backend dependency tree or Vercel function bundle. The runner forces production mode and disables the optional template catalogue, n8n Assistant, and automatic version checks for this local reminder runner, so they do not require additional external services. Local n8n listens on `127.0.0.1:5678`; open `http://localhost:5678`. Complete the owner account setup yourself. Runtime dependencies, encrypted credentials, n8n's database, and its generated encryption key persist under `.data/n8n/`, which is excluded from git. Keep that directory private and back it up if needed. `CAMPUSPILOT_N8N_HOME` can override this base directory.

## Import and configure

1. Create a workflow and use **Import from File** to select `n8n/workflows/campuspilot-reminders.json`. Alternatively stop the editor, run `npm run n8n:import`, and restart it.
2. In **Generate deadline reminders**, select or create a **Header Auth** credential. Name the credential `CampusPilot reminders (private)`; header **Name**: `Authorization`; header **Value**: `Bearer <N8N_REMINDER_SECRET>`. Store it in n8n's credential manager, never inside workflow JSON.
3. Set the same independently generated secret (at least 32 characters) as **N8N_REMINDER_SECRET** in this project's Vercel Production settings and redeploy. Do not reuse JWT_SECRET, Google OAuth secrets, or the Vercel cron secret. This credential only authorizes reminder generation.
4. The workflow targets `https://ai-campus-codex.vercel.app`. To test a local backend instead, change both HTTP node URLs to `http://127.0.0.1:4000` and set the same secret in `backend/.env`.
5. Run **Execute workflow** with the manual trigger. All HTTP nodes must succeed and **Execution summary** must show `ok: true`, `source: n8n`, `created`, `skipped`, and `executedAt`. A repeat run can correctly create zero reminders when there is no new work due soon.
6. Check CampusPilot's Notifications page using the account that owns the due assignment/exam/session. Select **Publish** or **Activate**, depending on your n8n version, to enable the hourly trigger.

The schedule only runs while your Mac is awake and the n8n process remains running. Vercel's daily reminder cron stays enabled as a fallback. For continuous hourly production scheduling, host n8n on an always-on service; importing JSON alone does not activate automation.

## Submission and evidence

Submit the JSON in `n8n/workflows/`, this setup document, a screenshot of the connected workflow nodes, and one successful execution summary. The workflow is provided inactive so importing cannot immediately change production data. Export an updated workflow through the editor's **Download** action or `npm run n8n:export` (writes a private copy to `.data/n8n/campuspilot-reminders-export.json`). Check exports for hardcoded authorization values before sharing. Credentials are not part of the public submission.

## API contract

`POST /api/automations/n8n/reminders`

Header: `Authorization: Bearer <N8N_REMINDER_SECRET>`

Success: `{ "ok": true, "source": "n8n", "created": 2, "skipped": 3, "executedAt": "..." }`

Wrong or absent secret: 401. Wrong method: 405. Database/job error: 500; n8n retries up to three attempts. Requests cannot specify another user's ID or arbitrary actions. Repeated runs are safe through backend deduplication.

Official references: https://docs.n8n.io/workflows/export-import/ and https://docs.n8n.io/integrations/builtin/credentials/httprequest/

## Verified demo run — 2 December 2026

The workflow imported into local n8n 2.49.9 and completed a live manual execution against the Vercel production endpoints. All executable nodes succeeded; the endpoint returned `ok: true`, `source: n8n`, `created: 0`, and `skipped: 0` because no academic records were due inside the reminder window at that moment. The local workflow was then published for hourly execution. Backend tests separately verify actual reminder creation and repeat-run deduplication. The committed JSON was exported from that working instance, with personal sharing metadata removed and the private credential reference replaced by a portable placeholder; the submission copy remains inactive on import.

A further live run after the startup configuration change succeeded at `2026-12-02T16:34:26.336Z`, returning `ok: true`, `source: n8n`, `created: 0`, and `skipped: 0`. The runner now forces production mode and disables optional template catalogue requests.
