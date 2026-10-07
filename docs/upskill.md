# ATS Lite Upskill Lab

This guide turns the applicant tracking system into a training lab for multi-actor authorization, public intake, upload scanning, calendar conflicts, structured feedback, and templated email. It is written for a junior engineer working toward mid-level ownership: every claim points at a line you can open, and every exercise has a **Check** you can run or grep.

## Contents

1. [Before You Start](#before-you-start)
2. [System Map](#system-map)
3. [The Request Lifecycle](#the-request-lifecycle)
4. [Endpoint Catalog](#endpoint-catalog)
5. [Feature Traces](#feature-traces)
6. [Concept Chapters](#concept-chapters)
7. [Senior Review Findings](#senior-review-findings)
8. [Debugging Scenarios](#debugging-scenarios)
9. [Exercise Ladder](#exercise-ladder)
10. [Compared With The .NET Twin](#compared-with-the-net-twin)
11. [Interview Prep From This Code](#interview-prep-from-this-code)
12. [Verification Notes](#verification-notes)

## Before You Start

This repo is a standalone copy of `apps/27-ats-lite` from the monorepo [elirc/newcodex3](https://github.com/elirc/newcodex3). It needs:

- `@learning/shared` ([packages/shared](https://github.com/elirc/newcodex3/tree/main/packages/shared)): `asyncRoute`, `errorHandler` ([http.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/http.ts)), `requireAuth`, `SessionUser`, the `Role` string union ([rbac.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/rbac.ts)), `ConflictError`, `NotFoundError` ([errors.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/errors.ts)).
- `../../../tsconfig.base.json` and the monorepo root `package.json`.
- PostgreSQL (`DATABASE_URL`) and a Resend key (`RESEND_API_KEY`; the default `re_learning` at [templates.ts L5](../server/src/email/templates.ts#L5) is a placeholder).

There are no tests and no migrations.

**Inferred commands (not run; from the newcodex3 root):**

| Goal | Command |
| --- | --- |
| Install | `npm install` |
| Run API (port 4027 unless `PORT`, [index.ts L24](../server/src/index.ts#L24)) | `npm run dev -w @learning/ats-lite-server` |
| Run UI | `npm run dev -w @learning/ats-lite-client` |
| Seed (destructive; also creates the two email templates the code requires) | `npm run seed -w @learning/ats-lite-server` |

Exercises run with `grep` or `node --test` on functions copied from the source; `render`, `mapScannerWebhook`, and the overlap predicate are pure.

## System Map

```text
client/src/App.tsx               local pipeline board, Advance button, no fetch

server/src/index.ts              helmet, cors, json(2mb), demo user (admin unless x-interviewer), errorHandler
  -> jobs/routes.ts              public list + public by slug; create + publish (requireAuth)
     -> jobs/service.ts          slugify, createJob, publishJob (owner only), listPublicJobs, getPublicJob
  -> applications/routes.ts      public apply; stage move (requireAuth); resume-scan webhook (public)
     -> applications/service.ts  submitApplication -> enqueueVirusScan (stub) -> sendTemplateEmail
                                 moveApplication (recruiter or admin), updateResumeScan (updateMany by key)
        -> uploads/scan.ts       enqueueVirusScan, mapScannerWebhook
        -> email/templates.ts    load template by key, render {{vars}}, Resend
  -> interviews/routes.ts        schedule + feedback (requireAuth)
     -> interviews/service.ts    assertNoInterviewConflict, scheduleInterview -> email, submitFeedback (upsert)
```

File inventory (`wc -l`):

| File | Lines | Role |
| --- | --- | --- |
| [server/src/index.ts](../server/src/index.ts) | 24 | Wiring and demo identity |
| [server/src/jobs/routes.ts](../server/src/jobs/routes.ts) | 20 | Job routes |
| [server/src/jobs/service.ts](../server/src/jobs/service.ts) | 34 | Job lifecycle |
| [server/src/applications/routes.ts](../server/src/applications/routes.ts) | 28 | Intake, stage, webhook routes |
| [server/src/applications/service.ts](../server/src/applications/service.ts) | 45 | Intake, stage moves, scan updates |
| [server/src/interviews/routes.ts](../server/src/interviews/routes.ts) | 30 | Interview routes |
| [server/src/interviews/service.ts](../server/src/interviews/service.ts) | 39 | Conflicts, scheduling, feedback |
| [server/src/email/templates.ts](../server/src/email/templates.ts) | 20 | Template rendering and sending |
| [server/src/uploads/scan.ts](../server/src/uploads/scan.ts) | 14 | Scan stub and verdict mapping |
| [server/prisma/schema.prisma](../server/prisma/schema.prisma) | 129 | 7 models, 4 enums |
| [server/prisma/seed.ts](../server/prisma/seed.ts) | 35 | Recruiter, interviewer, 2 templates, 1 open job |
| [client/src/App.tsx](../client/src/App.tsx) | 38 | Pipeline mock |

## The Request Lifecycle

[index.ts](../server/src/index.ts): `helmet()` ([L10](../server/src/index.ts#L10)), CORS for one origin ([L11](../server/src/index.ts#L11)), `express.json({ limit: "2mb" })` ([L12](../server/src/index.ts#L12)), then the demo identity ([L13-L16](../server/src/index.ts#L13-L16)):

```ts
req.user = { id: req.header("x-user-id") ?? "recruiter-1", email: ..., roles: [req.header("x-interviewer") ? "member" : "admin"] };
```

Read the role expression carefully: **no `x-interviewer` header means `admin`**. An empty header value is falsy, so `x-interviewer:` (empty) is also admin. Then the three routers ([L19-L21](../server/src/index.ts#L19-L21)) and the shared `errorHandler` ([L22](../server/src/index.ts#L22)).

Two separate role systems exist and never meet:

| System | Values | Where | Used by |
| --- | --- | --- | --- |
| Database `AtsRole[]` on `User` | `RECRUITER`, `INTERVIEWER`, `ADMIN` | [schema.prisma L10-L14](../server/prisma/schema.prisma#L10-L14), [L42](../server/prisma/schema.prisma#L42) | Nothing (`grep -rn "RECRUITER\|INTERVIEWER" server/src` prints nothing) |
| Session `roles` strings | `"admin"` or `"member"` | [index.ts L14](../server/src/index.ts#L14), shared `Role` type | Three `includes("admin")` checks |

The seeded recruiter has `ADMIN` in the database ([seed.ts L14](../server/prisma/seed.ts#L14)); that fact is irrelevant to every authorization decision in the code.

### Error to status mapping

| Error | Thrown at | Status |
| --- | --- | --- |
| Open job not found by slug | [jobs/service.ts L32](../server/src/jobs/service.ts#L32), [applications/service.ts L15](../server/src/applications/service.ts#L15) | 404 |
| Job not found or not yours (publish) | [jobs/service.ts L22](../server/src/jobs/service.ts#L22) | 404 |
| Application not found | [applications/service.ts L34](../server/src/applications/service.ts#L34), [interviews/service.ts L21](../server/src/interviews/service.ts#L21) | 404 |
| Not recruiter or admin (stage move, scheduling) | [applications/service.ts L35](../server/src/applications/service.ts#L35), [interviews/service.ts L22](../server/src/interviews/service.ts#L22) | **409** (a permission failure; 403 fits) |
| End before start | [interviews/service.ts L23](../server/src/interviews/service.ts#L23) | **409** (input error; 400 fits) |
| Interviewer overlap | [interviews/service.ts L16](../server/src/interviews/service.ts#L16) | 409 with `meta.conflictId` |
| Interview not yours (non-admin feedback) | [interviews/service.ts L33](../server/src/interviews/service.ts#L33) | 404 |
| Email template missing | [templates.ts L13](../server/src/email/templates.ts#L13) | **500** (plain `Error`), after the row was created |
| zod failures, Prisma FK/unique errors | routes / Prisma | **500** |

## Endpoint Catalog

| Method + path | Lines | Auth | Validation | Service |
| --- | --- | --- | --- | --- |
| `GET /api/jobs/public` | [jobs/routes.ts L8](../server/src/jobs/routes.ts#L8) | none | none | `listPublicJobs` |
| `GET /api/jobs/public/:slug` | [L9](../server/src/jobs/routes.ts#L9) | none | none | `getPublicJob` |
| `POST /api/jobs` | [L11-L14](../server/src/jobs/routes.ts#L11-L14) | requireAuth | four strings (empty allowed) | `createJob` |
| `POST /api/jobs/:jobId/publish` | [L16-L18](../server/src/jobs/routes.ts#L16-L18) | requireAuth | none | `publishJob` |
| `POST /api/applications/public` | [applications/routes.ts L8-L16](../server/src/applications/routes.ts#L8-L16) | none | slug, name, email format, resume metadata | `submitApplication` |
| `POST /api/applications/:applicationId/stage` | [L18-L21](../server/src/applications/routes.ts#L18-L21) | requireAuth | stage enum | `moveApplication` |
| `POST /api/applications/resume-scans` | [L23-L26](../server/src/applications/routes.ts#L23-L26) | **none** | `storageKey`, optional `clean`, `reason` | `updateResumeScan` |
| `POST /api/interviews` | [interviews/routes.ts L8-L18](../server/src/interviews/routes.ts#L8-L18) | requireAuth | ids, title, ISO datetimes | `scheduleInterview` |
| `POST /api/interviews/:interviewId/feedback` | [L20-L28](../server/src/interviews/routes.ts#L20-L28) | requireAuth | score 1 to 5, strings, record rubric | `submitFeedback` |

There are no read endpoints for recruiters or interviewers: no pipeline view, no application detail, no interview list. Everything after intake is write-only from the API's point of view.

## Feature Traces

### Trace 1: Create and publish a job

`POST /api/jobs` ([jobs/routes.ts L11-L14](../server/src/jobs/routes.ts#L11-L14)) creates a `DRAFT` posting with `recruiterId = actor.id` and a timestamped slug ([jobs/service.ts L6-L18](../server/src/jobs/service.ts#L6-L18)). `POST /:jobId/publish` finds the job **by id and recruiter** ([L21](../server/src/jobs/service.ts#L21)) and sets `OPEN`. Unlike the stage and scheduling checks, publish has no admin bypass, so even an admin cannot publish someone else's job. There is no way to close a job; `CLOSED` ([schema.prisma L19](../server/prisma/schema.prisma#L19)) is never written.

### Trace 2: A candidate applies

`POST /api/applications/public` with `{ "jobSlug": "senior-frontend-engineer", "candidateName": "Morgan Lee", "candidateEmail": "morgan@example.com", "resume": { "fileName": "cv.pdf", "mimeType": "application/pdf", "sizeBytes": 120000, "storageKey": "resumes/morgan-cv.pdf" } }`:

1. zod ([applications/routes.ts L9-L14](../server/src/applications/routes.ts#L9-L14)). `candidateEmail` must look like an email; `candidateName` and every resume string can be anything, including empty; `sizeBytes` has no maximum.
2. Only `OPEN` jobs accept applications ([applications/service.ts L14-L15](../server/src/applications/service.ts#L14-L15)).
3. One `create` with a nested `resume: { create: input.resume }` ([L17-L25](../server/src/applications/service.ts#L17-L25)) inserts both rows atomically; `scanStatus` defaults to `PENDING` ([schema.prisma L88](../server/prisma/schema.prisma#L88)).
4. `enqueueVirusScan` ([L27](../server/src/applications/service.ts#L27)) is a stub that only builds an id string ([scan.ts L6-L8](../server/src/uploads/scan.ts#L6-L8)).
5. `sendTemplateEmail("application_received", ...)` ([L28](../server/src/applications/service.ts#L28)) loads the template and calls Resend. If the template row is missing, this throws after the application exists.
6. The response includes the application, its resume row, and the full job row ([L24](../server/src/applications/service.ts#L24)), including `recruiterId`, to an anonymous caller.

The `storageKey` comes from the candidate. There is no upload endpoint or presigned URL here, so the server records whatever key the client claims, without checking that the object exists or belongs to this candidate.

### Trace 3: The scanner calls back

`POST /api/applications/resume-scans` with `{ "storageKey": "resumes/morgan-cv.pdf", "clean": true }` ([applications/routes.ts L23-L26](../server/src/applications/routes.ts#L23-L26)) has no `requireAuth`, no shared secret, and no signature check. `mapScannerWebhook` ([scan.ts L10-L14](../server/src/uploads/scan.ts#L10-L14)) turns `clean: true` into `CLEAN`, `clean: false` into `INFECTED`, and a missing verdict into `FAILED`. `updateResumeScan` uses `updateMany` by `storageKey` ([applications/service.ts L41-L44](../server/src/applications/service.ts#L41-L44)) because `storageKey` is not unique ([schema.prisma L87](../server/prisma/schema.prisma#L87)), so one callback can update several resumes. Nothing reads `scanStatus` anywhere (`grep -rn scanStatus server/src` prints only the write at [L43](../server/src/applications/service.ts#L43)), so the verdict currently gates nothing.

### Trace 4: Move a candidate

`POST /api/applications/:id/stage` with `{ "stage": "OFFER" }`: parse the enum ([applications/routes.ts L19](../server/src/applications/routes.ts#L19)), load the application with its job ([applications/service.ts L33](../server/src/applications/service.ts#L33)), allow if the actor is the job's recruiter **or** has `admin` ([L35](../server/src/applications/service.ts#L35)), then set the stage ([L36](../server/src/applications/service.ts#L36)). Any stage can follow any other: `HIRED -> APPLIED` and `REJECTED -> OFFER` both succeed. No history row is written, so "who moved Morgan to Offer, and when?" has no answer.

### Trace 5: Schedule an interview

`POST /api/interviews` with `{ "applicationId": "...", "interviewerId": "interviewer-1", "title": "Technical", "startsAt": "2026-10-20T15:00:00Z", "endsAt": "2026-10-20T16:00:00Z" }`:

1. zod ISO datetimes, converted to `Date` ([interviews/routes.ts L9-L17](../server/src/interviews/routes.ts#L9-L17)).
2. Application must exist; actor must be recruiter or admin ([interviews/service.ts L20-L22](../server/src/interviews/service.ts#L20-L22)).
3. `endsAt > startsAt` ([L23](../server/src/interviews/service.ts#L23)).
4. `assertNoInterviewConflict` ([L7-L17](../server/src/interviews/service.ts#L7-L17)): any existing interview for the same interviewer with `startsAt < newEnd` and `endsAt > newStart`. The `[interviewerId, startsAt, endsAt]` index ([schema.prisma L106](../server/prisma/schema.prisma#L106)) supports this lookup. The `excludeInterviewId` parameter exists for rescheduling but no caller passes it.
5. Create ([L26](../server/src/interviews/service.ts#L26)) and email the candidate ([L27](../server/src/interviews/service.ts#L27)).

`interviewerId` is not checked to be a user with the `INTERVIEWER` role; an unknown id fails the foreign key at insert (500). The candidate's own calendar is not checked: the same application can have two overlapping interviews with different interviewers.

### Trace 6: Submit feedback

`POST /api/interviews/:id/feedback` ([interviews/service.ts L31-L39](../server/src/interviews/service.ts#L31-L39)):

1. Look up the interview **where the actor is the interviewer** ([L32](../server/src/interviews/service.ts#L32)).
2. If not found and the actor is not admin, 404 ([L33](../server/src/interviews/service.ts#L33)). If not found and the actor **is** admin, execution continues even when the interview does not exist at all.
3. `upsert` on `interviewId` (unique, [schema.prisma L112](../server/prisma/schema.prisma#L112)) ([L34-L38](../server/src/interviews/service.ts#L34-L38)): first submission creates, later submissions overwrite every field **and** `authorId`. An admin "editing" feedback becomes its author.

### Trace 7: Rendering an email

`render` ([templates.ts L7-L9](../server/src/email/templates.ts#L7-L9)) folds over the data object and calls `text.replaceAll("{{key}}", value)` for each entry. With the seed templates ([seed.ts L18-L19](../server/prisma/seed.ts#L18-L19)) and `{ candidateName: "Morgan", jobTitle: "Senior Frontend Engineer" }` you get the expected subject and body. Concept 4 shows three surprises this two-line function hides.

## Concept Chapters

### 1. Multi-actor authorization: who may do what to which record

An ATS has at least four actors (candidate, recruiter, interviewer, admin), and most rules are **relationship-based**, not role-based: "the recruiter *who owns this job*", "the interviewer *assigned to this interview*". The code has the right shape for relationship checks:

- Stage move and scheduling compare `application.job.recruiterId` with `actor.id` ([applications/service.ts L35](../server/src/applications/service.ts#L35), [interviews/service.ts L22](../server/src/interviews/service.ts#L22)).
- Feedback filters by `interviewerId: actor.id` in the query itself ([interviews/service.ts L32](../server/src/interviews/service.ts#L32)), so another interviewer's interview is simply "not found".

What breaks it is the role source (everyone is admin by default) and the admin bypass, which is applied inconsistently: present on stage moves, scheduling, and feedback; absent on job publishing. A good exercise is to write the policy as a table first (Exercise 13) and only then as code.

### 2. Interval overlap

Two intervals `[s1, e1)` and `[s2, e2)` overlap exactly when `s1 < e2 && e1 > s2`. The query at [interviews/service.ts L12-L13](../server/src/interviews/service.ts#L12-L13) is that predicate with the existing interview on one side. Because both comparisons are strict, the intervals are **half-open**: a 10:00 to 11:00 interview and an 11:00 to 12:00 interview do not conflict, which is what calendars want (verified in Exercise 6).

Check-then-insert has a race: two schedulers can both see "no conflict" and both insert. PostgreSQL can make the rule a constraint with an exclusion constraint over a range type (`EXCLUDE USING gist (interviewer_id WITH =, tstzrange(starts_at, ends_at) WITH &&)`, which needs the `btree_gist` extension for the equality part). Prisma does not model exclusion constraints, so it would live in a raw migration.

### 3. Webhooks are public endpoints

Any endpoint a third party calls is reachable by everyone. The scanner callback ([applications/routes.ts L23-L26](../server/src/applications/routes.ts#L23-L26)) therefore needs to prove the caller is the scanner. Common approaches: an HMAC signature over the raw body with a shared secret (verified with a constant-time compare), mutual TLS, or a private network path. It also needs to identify *which scan* it is reporting on with something the attacker cannot guess; a storage key chosen by the candidate is the opposite of that. And the verdict has to be enforced: a resume should be downloadable only when `scanStatus === "CLEAN"`.

### 4. Templating: escaping, `$` patterns, and order

`render` is two lines and has three properties worth knowing (all verified with `node --test`):

1. **No HTML escaping.** `candidateName` comes from the public form and is inserted into HTML verbatim. Someone can apply with *another person's* email and a name containing a link, and your company's mail domain delivers that HTML to them.
2. **`$` replacement patterns.** When the second argument of `String.prototype.replaceAll` is a string, JavaScript interprets `$&` (the match), `` $` `` (text before), `$'` (text after), and `$$`. A candidate named `$&` renders as `{{candidateName}}`; `$'` duplicates the rest of the template. Passing a function, `replaceAll(pattern, () => value)`, avoids this.
3. **Order-dependent second-order substitution.** Entries are applied in object order, so a `candidateName` of `{{jobTitle}}` is itself replaced by the job title on the next step.

The fix for all three is a real template engine with auto-escaping and an allowlisted variable set, or at minimum: escape HTML, use a replacer function, and render in a single pass over the template.

### 5. Side effects after commit

Both write flows send email *after* their insert ([applications/service.ts L17-L28](../server/src/applications/service.ts#L17-L28), [interviews/service.ts L26-L27](../server/src/interviews/service.ts#L26-L27)). If the email step throws (missing template, provider down), the client gets a 500 for a write that succeeded. Candidates retry; there is no unique constraint on `(jobId, candidateEmail)` (only an index, [schema.prisma L77](../server/prisma/schema.prisma#L77)), so retries create duplicate applications. The standard pattern is an outbox: insert an `EmailOutbox` row in the same transaction, return 201, and let a worker send.

## Senior Review Findings

**1. Every request is an admin by default.** [index.ts L14](../server/src/index.ts#L14) grants `admin` unless `x-interviewer` is present and non-empty. All three admin bypasses ([applications/service.ts L35](../server/src/applications/service.ts#L35), [interviews/service.ts L22](../server/src/interviews/service.ts#L22), [L33](../server/src/interviews/service.ts#L33)) are therefore open to any caller. Verified the expression with `node --test`. *Fix:* load roles from `User.roles` after real authentication; default to least privilege.

**2. The scan webhook is unauthenticated and keyed by a client-chosen value.** [applications/routes.ts L23-L26](../server/src/applications/routes.ts#L23-L26). Anyone can mark any resume `CLEAN` or `INFECTED` by `storageKey`, and `updateMany` can hit multiple rows. *Fix:* HMAC-signed callbacks, scan ids issued by the server, and a unique storage key generated server-side.

**3. Scan results gate nothing.** `scanStatus` is written once and read nowhere. *Fix:* any future resume download must require `CLEAN`; treat `PENDING` and `FAILED` as not downloadable.

**4. Database roles and session roles are disconnected.** `AtsRole` is never read; session roles are `admin`/`member`. *Fix:* one role model, loaded from the database, with a mapping table in code review.

**5. Authorization and input errors are 409s.** Permission failures ([applications/service.ts L35](../server/src/applications/service.ts#L35), [interviews/service.ts L22](../server/src/interviews/service.ts#L22)) and the end-before-start check ([L23](../server/src/interviews/service.ts#L23)) use `ConflictError`. Clients cannot distinguish "not allowed" from "slot taken". *Fix:* add `ForbiddenError` (403) and use `ValidationError` (400) for bad times.

**6. Admins can submit feedback for interviews that do not exist, and overwrite anyone's feedback.** [interviews/service.ts L32-L38](../server/src/interviews/service.ts#L32-L38): the guard only rejects non-admins; a missing interview then fails the foreign key (500); an existing one gets its feedback replaced, including `authorId`. *Fix:* always require the interview to exist; make feedback append-only or versioned; never rewrite `authorId`.

**7. Template rendering is injectable.** Concept 4: unescaped HTML, `$` patterns, and second-order substitution, all reproduced with `node --test`. Combined with an unverified `candidateEmail`, the public form becomes a way to send arbitrary HTML from the company's domain. *Fix:* auto-escaping engine, replacer function, allowlisted variables, and rate limits on public intake.

**8. Pipeline stages have no transition rules or history.** [applications/service.ts L36](../server/src/applications/service.ts#L36). *Fix:* a transition table (`REJECTED` and `HIRED` terminal unless reopened explicitly) and an `ApplicationStageChange` audit row per move.

**9. Interview conflicts are racy and one-sided.** Check-then-insert ([interviews/service.ts L25-L26](../server/src/interviews/service.ts#L25-L26)) and no candidate-side check. `excludeInterviewId` is never passed because there is no reschedule endpoint. *Fix:* exclusion constraint or `SERIALIZABLE` transaction; also check the application's other interviews.

**10. Email failure after commit, and duplicate applications.** Concept 5. *Fix:* outbox; a unique `(jobId, candidateEmail)` or an idempotency key on the public endpoint.

**11. The public apply response leaks internal fields.** `include: { job: true, resume: true }` ([applications/service.ts L24](../server/src/applications/service.ts#L24)) returns `recruiterId`, job status, and the resume's storage key to an anonymous caller. *Fix:* return `{ applicationId, status: "received" }`.

**12. Resume metadata is trusted.** Any `mimeType`, unbounded `sizeBytes`, any `storageKey` ([applications/routes.ts L13](../server/src/applications/routes.ts#L13)). *Fix:* server-issued upload URLs (as in app 24), an allowlist of document MIME types, a size cap.

**13. Scan job ids collide.** `scan_` + the first 12 base64url characters of the key ([scan.ts L7](../server/src/uploads/scan.ts#L7)) only encodes the first 9 bytes, so `resumes/abc.pdf` and `resumes/abd.pdf` both become `scan_cmVzdW1lcy9h` (verified). Harmless while it is a stub, wrong as soon as it is used as an id.

**14. Validation failures and constraint errors are 500s.** zod `.parse` everywhere, and Prisma FK errors for unknown `interviewerId`. *Fix:* map `ZodError` to 400, check referenced ids first.

**15. No read side.** There is no endpoint to list applications for a job, view an application, or list an interviewer's schedule, and the client is a local mock ([App.tsx](../client/src/App.tsx)) whose stage list omits `REJECTED`. *Fix:* `GET /api/jobs/:id/pipeline` scoped to the recruiter, `GET /api/interviews/mine` scoped to the interviewer.

## Debugging Scenarios

**"An interviewer moved a candidate to Offer."** Check whether the request carried `x-interviewer`; without it the caller was an admin (Finding 1).

**"A resume flagged INFECTED by our scanner shows CLEAN."** Look for a second call to `/resume-scans` with the same `storageKey` (Finding 2); nothing authenticates callbacks and the last write wins.

**"The candidate got a 500 but we have their application twice."** The email step threw after insert (missing template or Resend error), and the candidate retried (Finding 10). Check that the seed's `EmailTemplate` rows exist.

**"Scheduling a 15:00 interview right after a 14:00 to 15:00 one is allowed; is that a bug?"** No: the overlap check is half-open by design (Concept 2).

**"Two interviews for the same interviewer at the same time."** Two concurrent schedule requests passed the check together (Finding 9).

**"A candidate's name appears as `{{candidateName}}` in the email."** Their name contains `$&` (Concept 4).

**"Feedback author changed to the head of recruiting."** An admin submitted to the same interview and the upsert rewrote `authorId` (Finding 6).

## Exercise Ladder

### Level 1: Read and locate

**Exercise 1: Public surface.**
**Check:** `grep -rn "router\.\(get\|post\)" server/src | grep -v requireAuth` prints 4 lines: `applications/routes.ts` 8 and 23, `jobs/routes.ts` 8 and 9. Mark which one should not be public.

**Exercise 2: Every admin bypass.**
**Check:** `grep -rn 'includes("admin")' server/src` prints 3 lines (`applications/service.ts:35`, `interviews/service.ts:22`, `interviews/service.ts:33`). Confirm `jobs/service.ts` has none.

**Exercise 3: Dead model features.**
**Check:** `grep -rn "RECRUITER\|INTERVIEWER\|CLOSED" server/src` prints nothing; `grep -rn "excludeInterviewId" server/src` prints only lines 7 and 11 of `interviews/service.ts`.

### Level 2: Run the pure logic

Create `ats.test.mjs`:

```js
import test from "node:test";
import assert from "node:assert/strict";

// email/templates.ts L7-L9
function render(template, data) {
  return Object.entries(data).reduce((text, [key, value]) => text.replaceAll(`{{${key}}}`, value), template);
}
// uploads/scan.ts L10-L14
function mapScannerWebhook(p) {
  if (p.clean === true) return { status: "CLEAN", result: "No threats detected" };
  if (p.clean === false) return { status: "INFECTED", result: p.reason ?? "Threat detected" };
  return { status: "FAILED", result: p.reason ?? "Scanner did not return a verdict" };
}
// interviews/service.ts L12-L13
const overlaps = (a, b) => a.startsAt < b.endsAt && a.endsAt > b.startsAt;
```

**Exercise 4: Render the seed templates.**
**Check:** `render("Application received for {{jobTitle}}", { candidateName: "M", jobTitle: "Senior Frontend Engineer" }) === "Application received for Senior Frontend Engineer"`, and unknown placeholders survive: `render("{{interviewTitle}} {{x}}", { interviewTitle: "Onsite" }) === "Onsite {{x}}"`.

**Exercise 5: Scanner verdicts.**
**Check:** `{ clean: true, reason: "ignored" }` maps to `CLEAN`; `{ clean: false }` deep-equals `{ status: "INFECTED", result: "Threat detected" }`; `{}` maps to `FAILED`.

**Exercise 6: Half-open overlap.**
**Check:** with an existing 10:00 to 11:00 interview, 11:00 to 12:00 and 09:00 to 10:00 return `false`; 09:00 to 12:00 and 10:30 to 10:45 return `true`.

**Exercise 7: Who is admin?**
**Check:** port `roles = (h) => [h ? "member" : "admin"]`; `roles(undefined)` and `roles("")` are `["admin"]`, `roles("yes")` is `["member"]`.

### Level 3: Reproduce and fix findings

**Exercise 8: Template injection.** Goal: reproduce Concept 4.
**Check:** with `const html = "<p>Thanks {{candidateName}}, we received your application.</p>"`, `render(html, { candidateName: "$&" })` returns the template unchanged; `render("A {{n}} B", { n: "$'" }) === "A  B B"`; `render("Hi {{candidateName}}", { candidateName: "{{jobTitle}}", jobTitle: "Engineer" }) === "Hi Engineer"`; and a name containing `<a href=...>` appears verbatim in the output.

**Exercise 9: A safe renderer.** Goal: write `safeRender(template, data)` that escapes `& < > " '`, uses a replacer function, and makes one pass with `/\{\{(\w+)\}\}/g`.
**Check:** `safeRender(html, { candidateName: "$&" })` contains `Thanks $&amp;,` (the `$` is literal and the `&` is HTML-escaped); `safeRender("Hi {{a}}", { a: "{{b}}", b: "x" }) === "Hi {{b}}"`; `safeRender("{{a}}", { a: "<b>" }) === "&lt;b&gt;"`.

**Exercise 10: Scan id collisions.** Goal: reproduce Finding 13.
**Check:** `` const id = (k) => `scan_${Buffer.from(k).toString("base64url").slice(0, 12)}` ``; `id("resumes/abc.pdf") === id("resumes/abd.pdf")` and both equal `"scan_cmVzdW1lcy9h"`. Fix it with a SHA-256 of the key (or a random id) and assert the two differ.

**Exercise 11: A transition table.** Goal: implement `canMove(from, to)`.
**Check:** `canMove("APPLIED", "SCREEN")`, `canMove("INTERVIEW", "REJECTED")` are `true`; `canMove("HIRED", "APPLIED")` and `canMove("REJECTED", "OFFER")` are `false`.

**Exercise 12: Webhook signature.** Goal: verify an HMAC.
**Check:** with `crypto.createHmac("sha256", secret).update(rawBody).digest("hex")` as the expected signature, your `verify(rawBody, signature, secret)` uses `crypto.timingSafeEqual` on equal-length buffers, returns `true` for the right signature and `false` for a one-character change, and does not throw on a wrong-length signature.

### Level 4: Design on paper (no source edits)

**Exercise 13: An authorization matrix.** Goal: rows for candidate, recruiter (own job), recruiter (other job), interviewer (assigned), interviewer (not assigned), admin; columns for apply, view application, move stage, schedule, submit feedback, edit feedback, view resume.
**Check:** your matrix gives "view resume" only to the owning recruiter, assigned interviewers, and admins, and only when `scanStatus` is `CLEAN`; and you note which current check (by file and line) each cell maps to, or "missing".

**Exercise 14: Email outbox.** Goal: replace inline sends.
**Check:** your design inserts an outbox row in the same transaction as the application or interview, stores the rendered subject and body (an auditable snapshot), and has a worker that marks rows sent with retries; the public endpoint returns 201 even if the provider is down.

**Exercise 15: Reschedule.** Goal: design `PATCH /api/interviews/:id`.
**Check:** your design passes `excludeInterviewId` to `assertNoInterviewConflict`, re-checks the candidate's other interviews, and emails the candidate only after commit.

## Compared With The .NET Twin

The twin ([elirc/newcodex3-27-ats-lite-net](https://github.com/elirc/newcodex3-27-ats-lite-net)) is one `Program.cs` with in-memory data. Read from source; not run.

| Concern | This TypeScript app | .NET twin |
| --- | --- | --- |
| Identity and roles | Header user, admin unless `x-interviewer` | None at all |
| Job lookup for applicants | By slug, `OPEN` only | By id, `Published` only |
| Resume scan states | `PENDING`, `CLEAN`, `INFECTED`, `FAILED`; webhook updates them | `Pending`, `Clean`, `Infected`; get-only property, no update path |
| Pipeline read | None | `GET /api/jobs/{jobId}/pipeline`, grouped by stage |
| Stage move | Recruiter or admin, any transition | Anyone, any transition |
| Conflict check | Same half-open predicate, DB query | Same predicate in LINQ; no end-after-start check, no application check |
| Feedback | One per interview, upserted, interviewer-scoped | Unlimited per interview, anyone, `Dictionary<string, int>` criteria |
| Email | Stored templates, Resend send | Caller supplies the template text; returns the rendered body with status `email-outbox-queued`; nothing sent |
| Template substitution | `replaceAll` with `$` patterns | `string.Replace`, which is literal (no `$` patterns) |

## Interview Prep From This Code

- **"How do you detect overlapping interviews?"** The half-open predicate, the index that serves it, the race, and the exclusion-constraint fix (Concept 2).
- **"How would you authorize an ATS?"** Relationship checks in queries (feedback's `interviewerId: actor.id`), a single role source, least privilege by default. Use Finding 1 as the cautionary example.
- **"How do you trust a webhook?"** HMAC over the raw body, server-issued ids, and enforcement of the result (Concept 3).
- **"What is wrong with this two-line template renderer?"** Concept 4's three properties; this is a strong code-review story.
- **"Why did the user get a 500 and a duplicate?"** Side effects after commit and the outbox pattern (Concept 5).

## Verification Notes

Refined on 2026-10-06 against the code at this commit; line references were read from source. Findings 1, 7, 13 and Exercises 4 to 8 and 10 were reproduced by running ported `render`, `mapScannerWebhook`, the scan-id builder, the overlap predicate, and the role expression with `node --test` on Node 22: 9 tests, all passing. Level 1 greps were run. Nothing was installed; Postgres, Prisma, Resend, and the client were not run, so status codes come from reading the shared `errorHandler` and the throw sites.
