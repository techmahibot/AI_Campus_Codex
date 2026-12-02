# Google Calendar on Vercel

The authenticated Calendar screen supports user-initiated two-way sync with the primary Google calendar. Timetable classes and study sessions are not uploaded. Sync imports Google edits/deletions and uploads local events in the next 60 days; deleting a linked local event also deletes its Google event.

## Production configuration

1. Create a dedicated Google Cloud project, enable Google Calendar API, and configure Google Auth Platform branding and audience.
2. Create an OAuth **Web application** client with this exact redirect URI:
   `https://ai-campus-codex.vercel.app/api/v1/integrations/google/callback`
3. Add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, and a random `GOOGLE_TOKEN_ENCRYPTION_KEY` of at least 32 characters to this project's Vercel **Production** environment. Never add the secrets to git or frontend `VITE_` variables. Keep the encryption key stable so existing encrypted tokens remain readable.
4. Redeploy. The Calendar screen reports whether the deployment is configured. Connect from a signed-in CampusPilot account and explicitly approve Google's Calendar consent screen.
5. While the OAuth application is in Testing, add each demo account to Google Auth Platform's Test users. Testing tokens can expire; reconnect when prompted. Public use may require Google verification before publishing.
6. Return to Calendar after consent and press **Sync next 60 days** only when ready to import Google events and upload local events. Refresh the app to verify persistence. Test with a dedicated account/calendar before using personal data.

Google's API and OAuth requirements apply independently of the Vercel deployment. This document does not imply Google configuration or live authorization has been completed.
