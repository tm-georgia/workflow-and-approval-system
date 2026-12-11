# Workflow and Approval System

**CPE 334 — Workflow and Approval System**

A web-based departmental purchase request and approval system.
**Integrated product feature baseline:** `82a6890`
**Latest staging merge:** `7073cb0`

## Features

The integrated product feature baseline contains the following features:

| Feature | Description | Status |
|---|---|---|
| F-01 | User authentication and role-based access | Integrated |
| F-02 | Request submission and requester workspace | Integrated |
| F-03 | Assigned review, approval and rejection | Integrated |
| F-04 | Decision reasons and ordered review history | Integrated |
| F-05 | Return requests for correction and requester resubmission | Integrated |
| F-06 | Filter the requester's own requests by current status | Integrated |
| F-07 | Display approved, rejected, returned and total decision counts for the authenticated requester | Integrated |

F-07 provides a decision summary for the signed-in Requester. The backend restricts access to authenticated Requesters and calculates counts from their own requests. Legacy approvals and rejections without corresponding history events are included exactly once.

The latest staging merge also includes a one-time UAT account provisioning utility through PR #75. This is a separate operational change, not an additional product feature. Its inclusion in staging does not mean it has been executed or that production accounts have been modified.

## Local prerequisites

- Windows PowerShell.
- PostgreSQL 18 tools/server.
- Node.js 24.15 or a compatible newer runtime. The locked jsdom version requires at least Node 24.15 on the Node 24 line.
- Install locked dependencies with `npm ci` in both `server` and `client`.

Create your private `server/.env` yourself with:

- `DATABASE_URL`
- `JWT_SECRET` — a long random secret of at least 32 characters.

Keep this file untracked. Never include real environment values in screenshots or reports. This project setup does not create or edit `.env` files.

Optional environment variables:

- `DESIGNATED_REVIEWER_EMAIL` selects an existing Reviewer. The synthetic demo default is `reviewer@example.test`.
- `PORT` defaults to `3000`.
- `HOST` defaults to `127.0.0.1`.

Use `HOST=0.0.0.0` behind the appropriate production/container network and TLS setup.

## Database and development

From the `server` directory, run:

```powershell
npm run generate
npm run migrate
npm run seed
npm run dev
```

The migration adds nullable assignment without deleting or backfilling existing records. Only new submissions receive the configured server assignment. An old unassigned request cannot be reviewed. Any desired backfill requires a separate reviewed decision.

The seed command upserts synthetic demo users defined in `server/prisma/seed.ts`. Use it only with a development database. Never reuse demo credentials for real accounts.

In another terminal, from the `client` directory, run:

```powershell
npm run dev
```

Vite proxies `/api` to the backend on port 3000. Adjust the development proxy if you deliberately change the backend port.

## Build and run

From the `server` directory:

```powershell
npm run generate
npm run typecheck
npm run build
npm start
```

From the `client` directory, in a separate terminal:

```powershell
npm run build
npm run preview
```

The server build writes an ESM bundle to `server/dist/index.js`. Runtime npm dependencies remain external and must be installed.

Vite preview serves the built client files. Production hosting must route `/api` to the backend on the same origin. Development uses Vite's proxy.

HTTPS and production secure-cookie behavior are part of the deployment setup.

## Verification without touching the development database

From the `server` directory, run:

```powershell
npm test -- --reporter=verbose
```

After a fresh server build, include the real HTTP/restart smoke check:

```powershell
npm test -- --smoke --reporter=verbose
```

The test runner ignores inherited/developer database configuration. It initializes a fresh PostgreSQL cluster owned by a synthetic `workflow_test` database identity, listens only on loopback on an available port, applies migrations, seeds synthetic users, runs tests, and stops the cluster.

It generates its JWT secret in memory and never prints it. No existing database is deleted or reset.

Synthetic records and execution logs remain in the ignored `.local/verification/<run-id>/` directory. Existing regression test cleanup is confined to this newly created cluster.

On Windows, the runner may need permission to create PostgreSQL's restricted process token. It must run under the same OS user that owns its test cluster.

`PG_BIN` can override the directory containing `initdb` and `pg_ctl`. The default is:

```text
C:/Program Files/PostgreSQL/18/bin
```

Keep commands on the same machine. This is a local test harness, not cloud deployment tooling. The synthetic trust-authenticated test cluster is stopped after verification and should never be exposed to a public interface.

From the `client` directory, run:

```powershell
npm test
npm run build
```

Frontend tests simulate API responses. Backend tests and the optional built-server smoke check establish real database behavior.

### Latest recorded automated verification

The latest full automated verification was completed on local commit `0aea2fb`:

| Verification | Result |
|---|---|
| Backend tests | 113/113 passed across 10 test files |
| Frontend tests | 38/38 passed across 7 test files |
| Combined tests | **151/151 passed** |
| F-07 backend tests | 5/5 passed |
| F-07 frontend tests | 5/5 passed |
| Frontend production build | Successful |
| Backend production build | Successful, including TypeScript type checking |

These results document local test and build execution on `0aea2fb`. They do not establish that the final deployed production candidate has passed runtime, database persistence, migration, or release verification.

Full historical commands, results, and version provenance are recorded in the [requirements traceability matrix](docs/traceability.md). Earlier Sprint 1 and Sprint 2 verification records retain their original execution versions.

## F-07 decision summary

The decision summary is available to authenticated Requesters through:

```text
GET /api/requests/mine/decision-summary
```

The endpoint:

- Requires an authenticated Requester.
- Returns approved, rejected, returned, and total decision counts.
- Limits the summary to the signed-in Requester's own requests.
- Rejects unauthenticated access with HTTP `401`.
- Rejects Reviewer access with HTTP `403`.
- Includes legacy approvals and rejections without corresponding history events exactly once.

The frontend displays loading and error/retry states while retrieving the summary.

Relevant automated test files:

```text
server/test/decision-summary.test.ts
client/src/DecisionSummary.test.tsx
```

Both test files passed all five tests on local commit `0aea2fb`. Manual local UAT on the integrated F-07 source at `82a6890` also confirmed Requester access (200), Reviewer access (403), and signed-out access (401).

Refer to the [traceability matrix](docs/traceability.md) for the recorded verification evidence and remaining verification gaps.

## Documentation and acceptance

Review the following documents before claiming acceptance:

- [System Software Design Specification](docs/system-sds.md)
- [Software Requirements Specification](docs/srs.md)
- [Feature inventory](docs/features.md)
- [Traceability matrix](docs/traceability.md)
- [Sprint plans](docs/sprints/plan.md)
- [Sprint 1 verification report](docs/sprints/sprint-1/verification.md)
- [F-07 decision summary contract](docs/sprints/sprint-3/F-07-decision-summaries.md)
- [F-03 Reviewer feature contract](docs/sprints/sprint-1/F-03-reviewer.md)
- [Product Definition of Done](docs/sprints/sprint-1/product-dod.md)

Teammate review and Git submission/integration remain separate approval steps.

The one-time UAT account provisioning utility introduced through PR #75 is an operational task separate from normal application startup and product deployment. It must be handled through a separately controlled procedure.

Deployment verification of the final candidate, including runtime access, database persistence, migration and grant checks, and end-to-end workflow continuity, must be completed and documented before claiming final deployment acceptance.