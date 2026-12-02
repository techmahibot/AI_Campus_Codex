# Chavi's CampusPilot Demo Guide

## Demo flow

1. Sign in and show the Overview: it summarizes pending assignments, upcoming exams, and progress.
2. Add an assignment and an exam. Mention that assignments track due dates, effort, priority, and subject.
3. Add subjects and weekly classes in Timetable. Explain that timetable entries recur by weekday and overlapping class times are rejected.
4. Record attendance against a class date. Attendance and Analytics use recorded eligible sessions; excused classes are excluded from the estimate.
5. Add personal calendar events. They count as busy time for study planning.
6. In AI assistant, ask for a task breakdown. Review it and explicitly save the proposed tasks.
7. In Study planner, choose tasks and a date range. The scheduler avoids weekly classes, calendar events, and already confirmed study sessions. Review proposed slots before confirming; the demo test placed work after an 8–9 AM busy event.
8. Show My tasks, Notifications, and Analytics. Explain that task breakdowns are separate from calendar time slots, reminders appear in-app, and Analytics summarizes the recorded data.
9. In Account, show timezone and study routine preferences. Sign out to finish.

## How to explain scheduling and conflicts

“The planner takes saved study tasks, the selected date range, my timezone, and my study preferences. It searches for available blocks and skips times occupied by timetable classes, personal calendar events, or confirmed study sessions. It gives me a proposal first. Nothing is scheduled until I review and confirm it. If I reschedule, the existing plan stays active until I confirm its replacement.”

## How to explain Calendar integration

“Personal events can be added directly to CampusPilot and are treated as busy time by the planner. If Google Calendar is configured by the app owner, I can connect it and sync events in both directions. I review the connection and sync before using it. Weekly classes and study sessions are not uploaded as Google Calendar events.”

## Local QA notes

- Checked desktop navigation and the assignment, exam, timetable, attendance, calendar, study planner, notifications, analytics, account preferences, task list, and sign-out flows using local sample records.
- Confirmed an overlapping class was rejected and the study proposal started after a conflicting personal calendar event.
- Checked the assignment and calendar layouts and account settings at a 390 px mobile viewport. Restored the normal desktop viewport afterward.
- The frontend production build passed (`npm run build -w frontend`).
- Browser notification permission was not requested during QA. On a supported HTTPS deployment, use **Enable browser notifications** and allow the browser prompt to receive laptop notifications.
- Google OAuth and live sync were not exercised; they require the app owner's configured OAuth credentials and a real consent flow.
- AI assistant responses depend on the configured AI provider. In local QA, the task breakdown fallback was used where provider access was unavailable.
