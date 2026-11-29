# F-06 — Filter authorized request lists

**Deliverable 2 Part C, 29 November 2026.** This local increment covers the Requester's purchase-request history. It depends on F-01 identity, F-02 owner retrieval, and the persisted workflow states from F-03 through F-05.

## Requirements

**FR-09 — Filter requests:** A user can filter only the requests they are authorized to view using agreed status/workflow fields.

The [feature inventory](../../features.md) assigns FR-09 and NFR-01–03 to F-06. The [SRS](../../srs.md) names these controls **NFR-01 — Reject unauthenticated access**, **NFR-02 — Enforce role and ownership**, and **NFR-03 — Persist workflow data**. The existing Requester list also enforces **BR-02 — Requester ownership**.

## Design

The Requester selects All statuses, Pending, Approved, Rejected or Returned in Request history. All statuses is the initial and clear selection. The selection applies to the request's current status. Earlier events remain available within a matching request.

`GET /api/requests/mine?status=RETURNED` accepts one uppercase RequestStatus value. Omit the parameter to retrieve all of the signed-in owner's requests. Return the existing list format, order and nested history. The API takes ownership from the authenticated session and applies both predicates in the PostgreSQL query. A valid filter with no matches returns HTTP 200 and an empty array. An invalid or repeated status returns 400 with the existing JSON error format after access checks. Filtering is read-only and uses the existing schema.

## Acceptance criteria and planned tests

| AC | Test | Setup, action and expected outcome |
|---|---|---|
| F06-AC01 | F06-T01, API/database | Give an owner requests in each of the four current states. Select each status. Only that owner's matching IDs are returned. |
| F06-AC02 | F06-T02, API/database | Give two Requesters records with the same status. Supply the other Requester's ID alongside the filter. The response excludes the other owner's row and history. A signed-out caller receives 401 and a Reviewer receives 403. |
| F06-AC03 | F06-T03, API/database | With mixed statuses, omit the filter after using it. All owned records return. A status with zero matches returns an empty list. Invalid or repeated status values receive 400. |
| F06-AC04 | F06-T04, UI | Start with All statuses, select one status and verify visible titles. Select a status with no matches, then clear via All statuses. Restore the original history without a write. |
| F06-AC05 | F06-T05, restart smoke | After a persisted status transition, restart the application against the same database. An authorized filtered read uses the current status and retains the event history. |

**Done** when the owner workflow, access checks and regression tests pass on the reviewed version. The team will decide whether further fields or a Reviewer workflow are needed within existing permissions.
