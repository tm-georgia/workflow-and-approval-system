# Deliverable 2 Part C — Sprint 3 checkpoint, 29 November 2026

## Tested version

**Verified locally on `3e0d246` with uncommitted Part C changes.**

Local branch `feature/sprint3-part-c` at staging base `3e0d246f545833c3354ee34d4d0f48e0d81fe186`, plus the uncommitted Part C changes in `C:\Users\ASUS\Downloads\workflow-and-approval-system\.local\worktrees\sprint-3-part-c`. The starting revision includes the merged approval, rejection and return/resubmission work. Inspection of the local refs and staging tree found the Sprint 3 allocation in the SRS, inventory and plan. The [F-06](F-06-filter-requests.md) and [F-07](F-07-decision-summaries.md) contracts, numbered AC and planned tests were written in this worktree before the application edits.

## Demonstrated workflow

On 29 November 2026 a Requester signed in to the Part C build at `http://localhost:3011` and opened **Request history**. The demo account owned three purchase requests. Chrome observed HTTP 200 for both `GET /api/requests/mine?status=APPROVED` and the subsequent `GET /api/requests/mine` after clearing the filter.

![Figure C-1. Request history with Approved selected and two approved rows.](figures/figure-c-1-approved.png)

**Figure C-1.** With **Approved** selected, the Requester saw **Monitor arms** and **Lab notebooks**. Both rows displayed APPROVED.

![Figure C-2. All statuses selected, with the pending Safety glasses request between two approved rows.](figures/figure-c-2-all-statuses.png)

**Figure C-2.** Selecting **All statuses** restored **Safety glasses** (PENDING) between the two approved purchases. All three requests appeared in their original order.

## Ownership evidence from the API test

The two-owner test gave both Requesters a PENDING request. The signed-in owner supplied the other Requester's ID together with the status filter. The API returned HTTP 200 and exactly the signed-in owner's matching ID. The response omitted the other owner's private history. The same query returned 401 when signed out and 403 for a Reviewer. [Test source](../../../server/test/request-filter.test.ts)

The full server run recorded this result in `tests.log` at line 106.

```text
✓ test/request-filter.test.ts > F06-T02 keeps session scope when another owner has a matching status 244ms
```

## F-06 verification results

| Test | Result on the tested version |
|---|---|
| F06-T01 | Each of PENDING, APPROVED, REJECTED and RETURNED returned exactly the matching owned fixture. |
| F06-T02 | With two Requesters holding PENDING records, the server excluded the other owner's record even when their ID was supplied. Signed-out access returned 401 and a Reviewer received 403. |
| F06-T03 | Omitting status restored the full owned ID set. A valid status with no matches returned an empty array. Empty, unknown and repeated parameters returned 400. |
| F06-T04 | The React tests selected Returned, observed no matches for Approved, and restored both original titles with All statuses. A delayed response from an older selection could not replace the cleared list. |
| F06-T05 | A fresh owner session after a built-server restart retrieved the persisted returned request and its complete ordered history using the status filter. |

## Commands and evidence

All commands ran from the Part C worktree root. The test runner provisioned and stopped its own loopback PostgreSQL cluster.

| Command | Observed outcome |
|---|---|
| `npm --prefix server ci --no-audit --no-fund` and `npm --prefix client ci --no-audit --no-fund` | Locked dependencies installed. |
| `npm --prefix server run generate` | Prisma Client generated from the staging schema. |
| `npm --prefix server test -- test/request-filter.test.ts` | Before implementation: 0 passed, 6 failed, 0 skipped. For the Pending case the existing response contained four owned IDs instead of one. |
| `npm --prefix server run build` | Typecheck and server bundle build passed. |
| `npm --prefix server test -- --smoke --reporter=verbose` | 108 passed, 0 failed, 0 skipped across nine files. The subsequent real HTTP/restart smoke passed, including F06-T05. |
| `npm --prefix client test` | 33 passed, 0 failed, 0 skipped across six files. |
| `npm --prefix client run build` | Client typecheck and Vite production build passed. |
| `git diff --check` | Passed. |

The initial run is under `.local/verification/2026-11-29T07-02-57-808Z-6b83eb8b/`. The final server results and restart check are in `tests.log` and `production-smoke.log` under `.local/verification/2026-11-29T07-04-50-057Z-605fe23e/`. The existing successful-approval smoke fixture was given the reason required by the merged F-04 contract. UI tests use mocked HTTP responses; the server suite and smoke exercise PostgreSQL.

The walkthrough used the separate Compose project `workflow-part-c-demo`. Both running containers reported the Part C worktree as their Compose working directory. The browser footer showed `development`. Docker identified the images used for the walkthrough as follows.

| Component | Running image ID |
|---|---|
| Client on loopback port 3011 | `sha256:7567232bfd9faa6b70333180a0714f8a434ffb61a4842d41cf2903990509c6e1` |
| Server responding to the history reads | `sha256:fff13f0230a8d21b72f43c446384309116ce4bc9c5d35219d49f3dac3e6b4e98` |

SHA-256 of the changed application and test files on disk:

```text
60971D2E20CFF7A3AB321812AD801859FDB655D47844F6B154F2F0D1CC283F2D  client/src/App.tsx
90F9CEF2D0B84F401AABFDEEDE0C323EAD0670D339BE7AB1E649423F917F511E  client/src/RequestStatusFilter.test.tsx
EE73CD0C528990A13C0E66AB0665C8966B06ECD8DFC10041289CBC639870E068  server/src/requests.ts
CBC4995F385C723346074EA701397F09D2E8CBF48268D7B6714E4A2DE46A2232  server/test/request-filter.test.ts
30D3AC0390A9BF21A6D3697DDECC85F10ACC1E7775ED9867B0BF3126E566F85B  server/scripts/smoke.mjs
```

## F-06 — Filter authorized request lists

**Deliverable 2 Part C, 29 November 2026.** This local increment covers the Requester's purchase-request history. It depends on F-01 identity, F-02 owner retrieval, and the persisted workflow states from F-03 through F-05.

### Requirements

**FR-09 — Filter requests:** A user can filter only the requests they are authorized to view using agreed status/workflow fields.

The [feature inventory](../../features.md) assigns FR-09 and NFR-01–03 to F-06. The [SRS](../../srs.md) names these controls **NFR-01 — Reject unauthenticated access**, **NFR-02 — Enforce role and ownership**, and **NFR-03 — Persist workflow data**. The existing Requester list also enforces **BR-02 — Requester ownership**.

### Design

The Requester selects All statuses, Pending, Approved, Rejected or Returned in Request history. All statuses is the initial and clear selection. The selection applies to the request's current status. Earlier events remain available within a matching request.

`GET /api/requests/mine?status=RETURNED` accepts one uppercase RequestStatus value. Omit the parameter to retrieve all of the signed-in owner's requests. Return the existing list format, order and nested history. The API takes ownership from the authenticated session and applies both predicates in the PostgreSQL query. A valid filter with no matches returns HTTP 200 and an empty array. An invalid or repeated status returns 400 with the existing JSON error format after access checks. Filtering is read-only and uses the existing schema.

### Acceptance criteria and planned tests

| AC | Test | Setup, action and expected outcome |
|---|---|---|
| F06-AC01 | F06-T01, API/database | Give an owner requests in each of the four current states. Select each status. Only that owner's matching IDs are returned. |
| F06-AC02 | F06-T02, API/database | Give two Requesters records with the same status. Supply the other Requester's ID alongside the filter. The response excludes the other owner's row and history. A signed-out caller receives 401 and a Reviewer receives 403. |
| F06-AC03 | F06-T03, API/database | With mixed statuses, omit the filter after using it. All owned records return. A status with zero matches returns an empty list. Invalid or repeated status values receive 400. |
| F06-AC04 | F06-T04, UI | Start with All statuses, select one status and verify visible titles. Select a status with no matches, then clear via All statuses. Restore the original history without a write. |
| F06-AC05 | F06-T05, restart smoke | After a persisted status transition, restart the application against the same database. An authorized filtered read uses the current status and retains the event history. |

**Done** when the owner workflow, access checks and regression tests pass on the reviewed version. The team will decide whether further fields or a Reviewer workflow are needed within existing permissions.

## F-07 — Decision summaries and reports

**Deliverable 2 Part C, draft for teammate review, 29 November 2026.** The [feature inventory](../../features.md) assigns FR-10, BR-09 and NFR-01–04 to F-07. It depends on persisted decisions and ordered F-04/F-05 history and the F-06 authorization scope.

### Requirements

**FR-10 — Decision summaries:** Authorized users can view summaries calculated from persisted decisions within their permitted scope.

**BR-09 — Report authorization:** A decision summary includes only records the requesting user is authorized to see.

The [SRS](../../srs.md) also specifies **NFR-01 — Reject unauthenticated access**, **NFR-02 — Enforce role and ownership**, **NFR-03 — Persist workflow data**, and **NFR-04 — Protect credentials and secrets**.

### Proposed UI, API and counting rules

Start with a Requester-only summary in My requests. Proposed endpoint: `GET /api/requests/mine/decision-summary`. Derive the owner from the authenticated session before aggregating. Display labeled counts for approvals, rejections and returns, including zeros, plus a total. Provide loading, error and retry states. The read does not write requests or events. A Reviewer summary requires a separately agreed read scope.

Count persisted APPROVED, REJECTED and RETURNED actions. Each recorded return counts once, even when the owner subsequently resubmits. RESUBMITTED and PENDING contribute zero review decisions. For a Sprint 1 final decision with recorded Reviewer and decision time but no events, count the stored approval or rejection once. The team must confirm these counting rules before implementation. Return only aggregate integers; individual reasons, request details and user credentials are unnecessary for this report.

### Acceptance criteria and planned tests

| AC | Test | Setup, action and expected outcome |
|---|---|---|
| F07-AC01 | F07-T01, API/database | Seed an approval, rejection and return → resubmit → return. Expect approved 1, rejected 1, returned 2 and total 4. An owner with no decisions receives four zeros. |
| F07-AC02 | F07-T02, API/database | Add another owner's identical outcomes and attempt to pass their owner ID. Counts stay within the authenticated owner's scope. Signed-out access returns 401, a Reviewer returns 403, and neither response exposes counts. |
| F07-AC03 | F07-T03, persistence | Add a legacy final decision without events and a current final decision with an event. Count each once, restart, and verify the same totals via a fresh session. |
| F07-AC04 | F07-T04, UI and response contract | Render the returned counts, including zero. Simulate failure and retry. Verify only agreed count fields appear in the API response and the UI recovers without mutation. |

**Done** when the team confirms counting and read scope, the report uses the existing persisted data, all four planned tests and regressions pass, and a teammate reviews the tested version. This checkpoint delivers the contract and test plan.

## Remaining Sprint 3 work

The [sprint plan](../plan.md) sets the Part C checkpoint on 29 November and final delivery on 13 December 2026. Owners below are proposed team roles; intermediate dates are proposed targets. F-07 currently has contract and planned-test coverage only.

| Work | Proposed owner | Dependency | Next action | Target (2026) |
|---|---|---|---|---|
| F-06 teammate review | Teammate reviewer | Completed local walkthrough, F06-T02 output and both contracts | Review the filter changes, figures and access assertions. Record review findings. | 29 Nov |
| Final filter and report scope | Both teammates | FR-09, FR-10, BR-09 and existing visibility rules | Confirm whether any additional workflow fields are needed, the report audience, its counting unit and the legacy decision rule. | 2 Dec |
| F-07 decision summary | F-07 implementer | Agreed scope and F-04/F-05 persisted decisions | Build the authorized aggregate and UI; execute F07-T01–T04 against mixed owners, repeated returns and legacy records. | 7 Dec |
| Integration and regression | Teammate reviewer with both implementers | Reviewed F-06/F-07 changes | Resolve findings and integrate the reviewed changes. Identify the exact final candidate commit and its build. | 10 Dec |
| Final candidate evidence for Parts C, E and A | Both teammates | Reviewed, integrated candidate and identifiable build | Rerun F06-T01–T05 and the Approved/All statuses walkthrough. Record the verified commit in Parts C and E, then rerun the Part A continuity walkthrough on the same build and capture its results. | 13 Dec |
