# Google Calendar public access

Public information pages are served without authentication at `/about.html` and `/privacy.html`. The landing page and signed-in footer link to them. The privacy notice explains Calendar access, synchronization/deletion effects, storage, Gemini requests, retention, revocation, and the support/deletion contact. Review it as the application operator before publishing it.

## Google configuration

Project: CampusPilot AI (`starry-folder-516506-d2`).

- Application homepage: `https://ai-campus-codex.vercel.app/about.html`
- Privacy policy: `https://ai-campus-codex.vercel.app/privacy.html`
- Existing production callback: `https://ai-campus-codex.vercel.app/api/v1/integrations/google/callback`
- Requested scopes: `openid`, `email`, `https://www.googleapis.com/auth/calendar.events`.

The Calendar scope supports reading primary-calendar events for the student's calendar and conflict checks, importing incremental event changes, uploading user-created one-off events when Sync is selected, and deleting linked Google events when the user deletes them locally. Read-only scope cannot support those write/delete features. Email identifies the connected Calendar account; it is not Google Sign-In for CampusPilot.

Only user-authored chat history is supplied as history to Gemini. Assistant responses from scheduling/conflict/reminder routes may contain Calendar-derived details, so they are excluded from subsequent Gemini context. Imported Calendar records and OAuth tokens are not supplied as a dataset to Gemini.

## Publication and verification

1. Confirm the public pages are deployed and match actual data practices.
2. Save their URLs in Google Auth Platform > Branding.
3. Review Data Access and declare the scopes used by the code.
4. Verify ownership of the authorized application domain through Google Search Console using the project owner's account. Follow the verification method Google actually offers; do not claim verification without a successful result.
5. Change Audience from Testing to Production after reviewing Google's confirmation. Production mode is separate from verification approval; unverified-app warnings and user limits may remain until review succeeds.
6. In Verification Center, provide accurate scope justifications, any required demo video showing consent and Calendar sync, and policy confirmations. Google determines approval; do not state the app is verified while review is pending.

Each user must grant their own Calendar consent, and Workspace administrators may restrict access. Do not remove security protections or add every user as a tester as a substitute for verification.

References: https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification and https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification
