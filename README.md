# 27. Applicant Tracking System

An ATS-lite learning scaffold: recruiters create and publish job postings, candidates apply publicly with resume metadata, a scanner webhook records virus-scan verdicts, recruiters move applications through pipeline stages and schedule interviews with conflict detection, interviewers submit structured feedback, and candidates receive templated emails through Resend.

## What is actually in the code

- **Public job board and application intake**: open jobs by slug, applications with a nested `ResumeAsset` row: [jobs/service.ts](server/src/jobs/service.ts), [applications/service.ts](server/src/applications/service.ts).
- **Virus-scan hook states** (`PENDING`, `CLEAN`, `INFECTED`, `FAILED`) set by an unauthenticated webhook; the "enqueue" is a stub that returns a fake job id: [uploads/scan.ts](server/src/uploads/scan.ts).
- **Recruiter/admin authorization** on stage moves and interview scheduling, based on the job's `recruiterId` or an `admin` role string.
- **Interview conflict detection** with a half-open interval overlap query: [interviews/service.ts](server/src/interviews/service.ts).
- **Structured feedback**: score 1 to 5, recommendation, JSON rubric, notes; one feedback per interview, upserted.
- **Email templates** stored in the database with `{{placeholder}}` substitution: [email/templates.ts](server/src/email/templates.ts).
- **Pipeline board mock** with an Advance button that moves cards locally; no API calls: [client/src/App.tsx](client/src/App.tsx).

## Before you run anything

This repo is a standalone copy of `apps/27-ats-lite` from the monorepo [elirc/newcodex3](https://github.com/elirc/newcodex3). Server files import `@learning/shared`, and both `tsconfig.json` files extend `../../../tsconfig.base.json`; those only resolve inside the monorepo. The server also needs PostgreSQL (`DATABASE_URL`) and, for email, `RESEND_API_KEY`. There are no tests and no migrations.

Important for anyone experimenting: the demo identity middleware makes **every request an admin** unless it sends an `x-interviewer` header. The guide explains what that does to each authorization check.

## Where to go next

[docs/upskill.md](docs/upskill.md) traces each workflow with line references, teaches interval overlap, multi-actor authorization, webhook trust, and safe templating from this code, lists 15 verified review findings, and gives an exercise ladder whose Checks run with `grep` or `node --test`. The .NET twin is [elirc/newcodex3-27-ats-lite-net](https://github.com/elirc/newcodex3-27-ats-lite-net).
