# CampusPilot AI architecture

This diagram reflects the current repository implementation. The architecture blueprint is a target plan; features and external services are only considered implemented where they exist in this codebase.

## Application flow

```mermaid
flowchart LR
  Student[Student browser]

  subgraph Frontend[React + Vite frontend]
    Views[Views and shared shell]
    ApiClient[Typed API client\nrefresh-token handling]
    SocketClient[Authenticated Socket.IO client]
  end

  subgraph Backend[Express backend]
    Http[REST routes /api/v1]
    Auth[Auth, validation, rate limits]
    ApiControllers[Feature API controllers]
    Services[Services and repositories]
    Graph[LangGraph workflow\ncontext → priority → intent routing]
    Deterministic[Scheduling, conflict, reminder algorithms]
    ReminderJob[Reminder background job]
    Realtime[Socket.IO and optional Web Push]
    OAuth[Google OAuth and Calendar sync]
  end

  Prisma[Prisma client]
  Db[(PostgreSQL)]
  Google[Google Calendar API]

  Student --> Views
  Views --> ApiClient
  Views --> SocketClient
  ApiClient --> Http --> Auth --> ApiControllers --> Services --> Prisma --> Db
  ApiControllers --> Graph
  Graph --> Deterministic
  ReminderJob --> Prisma
  ReminderJob --> Realtime --> SocketClient
  Realtime -. optional push .-> Student
  ApiControllers --> OAuth --> Google
  OAuth --> Prisma
```

## Planning and confirmation

```mermaid
sequenceDiagram
  actor Student
  participant UI as React UI
  participant API as Express API
  participant Logic as Deterministic services / LangGraph
  participant DB as PostgreSQL

  Student->>UI: Request a plan or schedule review
  UI->>API: Authenticated request
  API->>Logic: Load owned academic data and evaluate constraints
  Logic->>DB: Read assignments, timetable, events and existing sessions
  DB-->>Logic: Current user data
  Logic-->>API: Proposal for review
  API-->>UI: Proposal; no schedule mutation yet
  Student->>UI: Confirm proposal
  UI->>API: Explicit confirmation
  API->>Logic: Recheck ownership, availability and conflicts
  Logic->>DB: Persist confirmed plan and sessions
  DB-->>UI: Confirmed result
```

## Current ownership boundaries

| Area | Current implementation |
| --- | --- |
| Academic foundation | Authentication, assignments, exams, dashboard, tasks and AI advice/planning |
| Campus scheduling | Subjects, recurring timetable, attendance, calendar, study planning, notifications and analytics |
| Google Calendar | Optional OAuth and user-triggered two-way sync of one-off events |
| Realtime reminders | In-app Socket.IO delivery; optional browser push when configured and enabled |

The app stores feature records and chat history. The blueprint's shared `AgentExecution` and `ToolExecution` persistence models are **not** present in the current schema; their fields and retention rules need agreement before a shared-schema change. The full team presentation is also a separate shared deliverable and is not included here.

## Deployment shape

The production Docker image serves the frontend, REST API, and Socket.IO from one origin, with PostgreSQL as a separate service. The Render Blueprint provisions a demo web service and database. See [deployment instructions](DEPLOYMENT.md) for the free-plan limits and required OAuth setup.
