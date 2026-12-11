# Part C — System-Level Software Design Specification

## 1. Purpose and scope

The integrated product feature baseline at `82a6890` supports authentication, submission, assigned review with reasons, owner correction after return, ordered history, filtering the owner's requests by current status, and F-07 decision summaries. One approval stage completes the departmental workflow.

The latest staging merge commit is `7073cb0`. It includes the integrated product features and a separate one-time UAT account provisioning utility. This operational utility is not part of the normal departmental purchase workflow.

## 2. Architecture and responsibilities

| Layer | Technology | Responsibility |
|---|---|---|
| Web client | React, TypeScript, Vite | Login; Requester submission/history; Reviewer queue and decision actions; decision summaries; form validation and loading/empty/success/error states. |
| API/application | Node.js, Express, TypeScript | Session identity, role/ownership/assignment checks, input validation, workflow rules, decision-summary authorization, safe JSON responses. |
| Persistence | PostgreSQL with Prisma ORM | Users, password hashes, requests, ownership, Reviewer assignment, status, decision identity/time; review events, migrations and seed data. |

The browser sends JSON requests to Express through same-origin `/api` routes. During local development Vite proxies `/api` to the backend. Express applies business rules and uses Prisma to access PostgreSQL. Client controls improve usability but are not authorization controls.

## 3. Current and planned data design

### Persistent entities

| Entity | Important fields | Relationships and constraints |
|---|---|---|
| User | id, email, passwordHash, role, createdAt | Unique email; role is REQUESTER or REVIEWER; password is a bcrypt hash. |
| Request | id, title, description, status, requesterId, assignedReviewerId, reviewerId, createdAt, decidedAt | Required Requester owner; optional assigned Reviewer and deciding Reviewer; initial status PENDING; assignment is server controlled. |
| ReviewEvent | id, requestId, actorId, action, occurredAt, reason | Retains ordered approval, rejection, return, and resubmission events; decision reasons are nonblank, while owner resubmission events have no reason. |

A Requester's owner relationship is separate from the assigned Reviewer and the Reviewer who decides. Existing request records are not automatically assigned by the F-03 migration. Final decision status, deciding Reviewer, and time remain on the request; F-04/F-05 events retain the reasoned decision history. A request can move from PENDING to APPROVED, REJECTED, or RETURNED; its owner can resubmit a RETURNED request to PENDING.

F-07 calculates decision summaries from persisted request and decision data. It does not require a separate summary entity. The summary is restricted to the authenticated Requester's own requests.

### Sprint 2 decision history

F-04 requires a trimmed, nonblank reason for approval and rejection and saves each decision with its ordered ReviewEvent in the same transaction. F-05 uses retained events for return/resubmission. The owner's `GET /api/requests/mine` response includes events ordered by occurrence time and event ID. Reviewer queue and decision responses do not include history; a separate Reviewer history-read permission remains undecided. Older Sprint 1 decisions remain readable without synthesized events.

On return, the assigned non-owner Reviewer changes PENDING to RETURNED and appends a reasoned event. On resubmission, the owning Requester supplies a nonblank title and description. The transaction trims both, moves RETURNED to PENDING, clears reviewerId and decidedAt, and appends RESUBMITTED with a null reason. The id, owner, assignment, creation time and earlier events survive. Each write predicates on identity and expected state. A losing concurrent write returns 409 and a failed event insert rolls back the transition.

The local restricted-role checks use the migration owner's explicit grants. The runtime role receives SELECT and INSERT on ReviewEvent, USAGE on its ID sequence, and UPDATE on the two editable Request columns in addition to existing privileges. Candidate migration and grant execution need separate release evidence. [F-05 verification](sprints/sprint-2/F-05-verification.md)

## 4. UI and navigation

| Screen/state | Behavior |
|---|---|
| Sign-in | Email/password form; show/hide password; safe invalid-login message. |
| Requester workspace | Submit title/description and view only the signed-in Requester's requests and statuses. Show loading, empty, submission-success, and safe error states. A successful submission remains successful if the subsequent history refresh fails. Display a separate history-refresh warning and provide a manual retry action with loading feedback. A successful retry updates the displayed history and clears the warning; a failed retry preserves previously displayed history and keeps the warning visible. Retrying history must not submit another request. |
| Reviewer workspace | Show only assigned, non-self-owned pending requests; require a reason for approve/reject/return; show loading, empty, success, error, and retry states; suppress duplicate submissions. |
| Returned request | Owner edits prefilled fields and resubmits. Both workspaces retain entered text when a submission fails. After success the assigned pending queue contains the corrected request. |
| Request history filter | Defaults to All statuses. Select Pending, Approved, Rejected or Returned to filter by current status. A valid selection with no matches shows an empty result. Clearing restores all owned records. The client discards stale responses after selection changes. |
| Decision summary | Authenticated Requesters can view approved, rejected, returned, and total decision counts for their own requests. Summary access is restricted by the API to the Requester role. |
| Current-user loading | Client obtains identity from `GET /api/auth/me`; it never chooses a role or owner ID. |

## 5. API conventions

The API uses JSON and safe error objects such as `{ "error": "user-safe message" }`. Password hashes, tokens, SQL, stack traces, and secrets are not returned.

| Method/path | Access | Purpose |
|---|---|---|
| POST /api/auth/login | Public | Verify credentials; return id/email/role and set an HTTP-only cookie. |
| POST /api/auth/logout | Public | Clear the cookie; return 204. |
| GET /api/auth/me | Signed in | Return identity from the verified session; otherwise 401. |
| POST /api/requests | Requester | Create a PENDING request using the session owner and server-designated Reviewer. |
| GET /api/requests/mine | Requester | Optionally accept one uppercase `status` value. Apply session owner and current status in the database query. Return requests newest first by createdAt, with each history oldest first by occurredAt then id. Omit status to clear. A valid filter with zero matches returns 200 and `[]`. Empty, unknown or repeated status returns 400 after access checks. |
| GET /api/requests/pending | Assigned Reviewer | Return only assigned, non-self-owned pending requests. |
| PATCH /api/requests/:id/decision | Assigned Reviewer | Approve/reject/return a pending request with a nonblank reason; persist status and event atomically. |
| PATCH /api/requests/:id/resubmit | Owning Requester | Revise and resubmit the same RETURNED request. Respond with the updated row and ordered history. |
| F-07 decision-summary API | Authenticated Requester | Return approved, rejected, returned, and total decision counts calculated from the Requester's own persisted requests. Reject unauthenticated and Reviewer access. |

Use 401 for missing or invalid sessions, 403 for forbidden role, ownership or assignment, 400 for invalid input, 404 for a missing request, 409 for an ineligible workflow state or a lost transition race, and a generic 500 for unexpected failures. The feature contracts linked from the [matrix](traceability.md) define endpoint-specific shapes and boundary behavior.

## 6. Role and permission matrix

| Operation | Signed out | Requester | Designated Reviewer |
|---|---|---|---|
| Sign in | Allowed | Allowed | Allowed |
| Retrieve current identity / sign out | No private identity | Own session | Own session |
| Submit a request | Denied | Allowed; owner comes from session | Denied |
| List own requests | Denied | Own records only | Denied |
| View pending review queue | Denied | Denied | Assigned, non-self-owned records only |
| Approve/reject/return | Denied | Denied | Assigned non-owner; pending-only; requires a reason |
| Filter and read request history | Denied | Own requests only | Not currently exposed |
| View decision summary | Denied | Own requests only | Denied |
| Edit and resubmit | Denied | Own RETURNED request only | Denied |

All authorization is enforced by the API and database predicates, not merely by hidden buttons.

## 7. Authentication and secrets

Passwords are checked using bcryptjs; only hashes are stored. Successful login issues a JWT with a one-hour expiry in the HTTP-only `accessToken` cookie. SameSite is Lax and Secure is enabled in production. `GET /api/auth/me` returns the verified account identity. Logout clears the browser cookie; copied tokens remain valid until expiry, a documented limitation of this design.

`DATABASE_URL` and `JWT_SECRET` are supplied through environment variables. Keep local values in the ignored `server/.env` and deployment values in a secret manager. Never commit secrets or include them in client code or submitted evidence.

## 8. Reproducibility and deployment

The README documents dependency installation, local environment configuration, PostgreSQL setup, Prisma migration/seed, development run, production build, and test commands. Synthetic seeded accounts are used.

The Lab 5 deployment uses a public Cloud Run frontend with a same-origin proxy to an IAM-protected backend, Cloud SQL for durable PostgreSQL storage, Secret Manager for credentials, Artifact Registry for images and GitHub Actions for release checks and deployment. The historical deployment record identifies its own release and image. Verifying the Deliverable 2 candidate requires its SHA, applied migrations and runtime grants, and an end-to-end check on that build. [Deployment and release record](labs/lab05/issue07-automated-deployment.md)

The one-time UAT account provisioning utility introduced through PR #75 is a separate operational task. It is not part of the normal application startup, product workflow, or automatic production deployment. Its execution requires a separately controlled procedure and verification.

## 9. Current implementation status

F-01, F-02, and F-03 are implemented and integrated into the Sprint 1 workflow.

The earlier Sprint 1 verification report records 55 backend and 19 frontend tests passing, along with builds/typechecks and database-backed restart smoke checks. These results represent the earlier Sprint 1 verification baseline.

### CHG-001 — Requester history recovery

CHG-001 extends F-02 so that a successful request submission remains acknowledged even if the subsequent history retrieval fails. The Requester receives a separate history-refresh warning and can retry retrieving history without submitting the request again.

The implemented behavior includes:
- Successful submission feedback is preserved when the history GET request fails.
- A separate warning informs the Requester that history could not be refreshed.
- A manual retry action retrieves history without creating another request.
- Loading feedback is displayed while the retry is in progress, and duplicate retry actions are prevented.
- A successful retry updates the displayed history and clears the warning.
- A failed retry preserves the previously displayed history and keeps the warning visible.
- Existing submission validation and POST-failure behavior remain unchanged.

CHG-001 verification results:
- All 27 client tests passed across 4 test files.
- The production client build completed successfully.
- Browser verification confirmed that a successful submission remains acknowledged after history retrieval fails.
- A subsequent successful retry updated the request history and cleared the warning without sending a second POST request.
- The implementation was approved and merged into `sprint-staging` through PR #52 on 28 November 2026 (merge commit `5328f22`).

These CHG-001 client test results are separate from the earlier Sprint 1 baseline counts above. They should not be added together as though they were one test run.

F-04 and F-05 are integrated, as is F-06 filtering by current status on the Requester's history. F-07 is also integrated in both the frontend and backend. Authenticated Requesters can view approved, rejected, returned, and total decision counts for their own requests. The API restricts summary access to the Requester role, rejects unauthenticated users and Reviewers, and includes legacy approvals and rejections without corresponding history events exactly once.

### Latest automated verification

Automated verification was completed on local commit `0aea2fb`:

- Backend: **113/113 tests passed across 10 test files**.
- Frontend: **38/38 tests passed across 7 test files**.
- Combined result: **151/151 tests passed**.
- Frontend production build completed successfully.
- Backend production build completed successfully, including TypeScript type checking.

These results document local test and build execution on `0aea2fb`. They do not establish that the final deployed production candidate has passed runtime, database persistence, migration, or release verification.

### Latest staging integration and operational change

PR #73 integrated the Sprint 3 documentation updates into `sprint-staging` at `9c8f5ea`.

PR #75 subsequently merged the one-time UAT account provisioning utility into `sprint-staging` at merge commit `7073cb0`. This is an operational account-provisioning change, not an additional F-01–F-07 product feature. The utility has not been established as executed by the local test/build results above, and its inclusion in staging does not establish that production accounts have been modified.

The [F-07 contract](sprints/sprint-3/F-07-decision-summaries.md) and [traceability matrix](traceability.md) record the feature requirements, implementation, and verification evidence separately. Final deployed-candidate verification, including runtime access, database persistence, migration and grant checks, remains outstanding.