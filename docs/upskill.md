# ATS-lite Upskill Lab

This guide turns the applicant tracking system into a training lab for multi-actor workflows, public application intake, resume scanning, pipeline movement, interview scheduling, feedback forms, and templated recruiting emails.

## Fast Track

**Inferred commands:** from [server/package.json](../server/package.json) and [client/package.json](../client/package.json).

| Goal | Command | Status |
| --- | --- | --- |
| Install | `npm install` from repo root | Inferred, not run |
| Run API | `npm run dev -w @learning/ats-lite-server` | Inferred, not run |
| Run UI | `npm run dev -w @learning/ats-lite-client` | Inferred, not run |
| Seed | `npm run seed -w @learning/ats-lite-server` | Inferred, not run |

First files to open:

1. [schema.prisma](../server/prisma/schema.prisma) - jobs, applications, resumes, interviews, feedback.
2. [applications/service.ts](../server/src/applications/service.ts) - public application and stage movement.
3. [interviews/service.ts](../server/src/interviews/service.ts) - conflict detection and feedback.
4. [uploads/scan.ts](../server/src/uploads/scan.ts) - virus-scan hook.
5. [email/templates.ts](../server/src/email/templates.ts) - template rendering.
6. [App.tsx](../client/src/App.tsx) - pipeline UI.

## System Map

```text
Public job page -> application + resume metadata -> scan hook
Recruiter dashboard -> pipeline move -> interview schedule
Interviewer -> structured feedback
Email templates -> candidate communication
```

## Key Flows

### Flow: Public Application

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Job lookup | Service | [jobs/service.ts](../server/src/jobs/service.ts) | Only open jobs are public | Draft leak |
| Application write | Service | [applications/service.ts](../server/src/applications/service.ts) | Creates candidate and resume asset | Duplicate candidate policy absent |
| Virus scan | Hook | [uploads/scan.ts](../server/src/uploads/scan.ts) | Enqueues scanner work | Resume must be quarantined until clean |
| Email | Integration | [email/templates.ts](../server/src/email/templates.ts) | Sends candidate confirmation | Template injection if unsafe |

### Flow: Schedule Interview

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Recruiter check | Service | [interviews/service.ts](../server/src/interviews/service.ts) | Only recruiter/admin schedules | Actor confusion |
| Conflict query | Service | [interviews/service.ts](../server/src/interviews/service.ts) | Uses interval overlap logic | Timezone/calendar integration absent |
| Feedback | Service | [interviews/service.ts](../server/src/interviews/service.ts) | Interviewer submits structured rubric | Rubric schema not versioned |

## Stack Mastery

**Interval overlap:** Conflict detection uses `startsAt < newEnd AND endsAt > newStart`. Junior answer names the rule; senior answer discusses timezone, buffers, calendar sync, and race conditions.

**Multi-actor workflow:** Candidate, recruiter, and interviewer routes should not share the same authorization assumptions.

**File handling:** Resume upload is metadata plus scan hook. Production systems quarantine until `CLEAN`.

## Pattern Cards

### Pattern: Public Intake, Private Pipeline

**Problem:** Candidates can apply, but only recruiters move pipeline stages.
**Real example:** [applications/service.ts](../server/src/applications/service.ts).
**Failure modes:** exposing recruiter operations on public routes.

### Pattern: Calendar Conflict Query

**Problem:** Prevent double-booking interviewers.
**Real example:** [interviews/service.ts](../server/src/interviews/service.ts).
**Failure modes:** inclusive endpoints, timezone conversion, concurrent scheduling.

### Pattern: Templated Email

**Problem:** Reuse recruiting communication safely.
**Real example:** [email/templates.ts](../server/src/email/templates.ts).
**Failure modes:** unsanitized HTML and missing template keys.

## Code Reading Gym

Annotation drills:

1. Annotate [applications/service.ts](../server/src/applications/service.ts): public flow and recruiter-only movement.
2. Annotate [interviews/service.ts](../server/src/interviews/service.ts): conflict logic.
3. Annotate [uploads/scan.ts](../server/src/uploads/scan.ts): scan status mapping.
4. Annotate [App.tsx](../client/src/App.tsx): client pipeline state vs server policy.

Fake-code contrast:

```ts
// Illustrative fake code: not from this repo.
await prisma.interview.create({ data: req.body });
```

Better shape: run actor checks and conflict detection through [interviews/service.ts](../server/src/interviews/service.ts).

## Quality Engineering

Testing recipes:

- Open job accepts public application.
- Draft job rejects public application.
- Recruiter can move application; unrelated user cannot.
- Overlapping interview times reject.
- Feedback requires assigned interviewer or admin.
- Resume scan webhook updates scan status.

Debug scenarios:

1. Candidate never receives email: inspect template key and provider response.
2. Interviewer double-booked: inspect overlap query and race handling.
3. Infected resume still visible: inspect scan-status enforcement.

Security checklist:

- Keep resume files private until scanned clean.
- Public routes must not expose internal notes.
- Stage movement requires recruiter/admin.
- Feedback routes require interviewer/admin.
- Template rendering should escape user content before production.

## Contribution Practice

Good first tickets:

1. Add duplicate application detection by job/email.
2. Add scan-status badge in the UI.
3. Add interview buffer minutes.
4. Add feedback rubric validation schema.
5. Add email preview endpoint for recruiters.

Mid-level tickets:

1. Add candidate timeline audit events.
2. Add calendar ICS invite generation.
3. Add resume presigned upload flow.
4. Add structured rejection email workflow.

Senior projects:

1. Design external calendar sync.
2. Design compliant candidate data retention/deletion.
3. Design extensible pipeline stages per job.

## Interview Prep From This App

System design: Design an ATS. Junior: jobs/applications. Mid-level: stages, interviews, feedback. Senior: multi-actor auth, file scanning, calendar conflicts, auditability, privacy, email workflows.

Code review: Block scheduling code that does not check interval overlap.

Behavioral: Use resume scan quarantine as an example of reducing security risk.

## Risk Register

| Risk | Evidence | Impact | Confidence | Suggested fix |
| --- | --- | --- | --- | --- |
| Scheduling race | [interviews/service.ts](../server/src/interviews/service.ts) | Double booking | Medium | Transaction with lock or calendar hold |
| Resume not enforced as clean | [uploads/scan.ts](../server/src/uploads/scan.ts) | Malware exposure | High | Gate download/view by scanStatus |
| Rubric not versioned | [schema.prisma](../server/prisma/schema.prisma) | Feedback drift | Medium | Version feedback forms |

## Verification Notes

Created on 2026-07-04. Commands were limited to filesystem writes/reads; no email, uploads, builds, or tests were run.
