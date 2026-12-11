# F-07 — Decision summaries and reports

**Deliverable 2 Part C, updated draft for teammate review, 11 December 2026.** The [feature inventory](../../features.md) assigns FR-10, BR-09 and NFR-01–04 to F-07. It depends on persisted decisions and ordered F-04/F-05 history and the F-06 authorization scope.

## Requirements

**FR-10 — Decision summaries:** An authenticated Requester can view a summary calculated from persisted decisions belonging to their own requests.

**BR-09 — Report authorization:** A decision summary includes only records the requesting user is authorized to see. The current F-07 scope is Requester-only; Reviewer access is not included.

The [SRS](../../srs.md) also specifies **NFR-01 — Reject unauthenticated access**, **NFR-02 — Enforce role and ownership**, **NFR-03 — Persist workflow data**, and **NFR-04 — Protect credentials and secrets**.

## UI, API and counting rules

The implemented summary is available to Requesters in My requests. The API endpoint is `GET /api/requests/mine/decision-summary`. The owner is derived from the authenticated session, not from a caller-supplied owner ID.

The summary displays labeled counts for approvals, rejections and returns, including zero values, plus a total. The UI provides loading and error handling. The summary is a read operation and does not write requests or events. Reviewer summary access is outside the current scope and would require a separately agreed authorization change.

Count persisted APPROVED, REJECTED and RETURNED actions. Each recorded return counts once, even when the owner subsequently resubmits. RESUBMITTED and PENDING contribute zero review decisions. For a Sprint 1 final decision with a recorded Reviewer and decision time but no events, count the stored approval or rejection once.

The report returns aggregate counts only. Individual reasons, request details and user credentials are not required in the response.

## Acceptance criteria and tests

| AC | Test | Setup, action and expected outcome |
|---|---|---|
| F07-AC01 | F07-T01, API/database | Seed an approval, rejection and return → resubmit → return. Expect approved 1, rejected 1, returned 2 and total 4. An owner with no decisions receives four zeros. |
| F07-AC02 | F07-T02, API/database | Add another owner's identical outcomes and attempt to pass their owner ID. Counts stay within the authenticated owner's scope. Signed-out access returns 401, a Reviewer returns 403, and neither response exposes counts. |
| F07-AC03 | F07-T03, persistence | Add a legacy final decision without events and a current final decision with an event. Count each once, restart, and verify the same totals via a fresh session. |
| F07-AC04 | F07-T04, UI and response contract | Render the returned counts, including zero. Simulate failure and retry. Verify only agreed count fields appear in the API response and the UI recovers without mutation. |

## Verification status

The F-07 implementation was integrated into `sprint-staging` at `82a6890`.

Manual UAT at `82a6890` confirmed that the Requester summary returned HTTP 200 with Approved 2, Rejected 1, Returned 1 and Total 4. A Reviewer received 403, and a signed-out request received 401.

Automated verification was subsequently completed on local commit `0aea2fb`:

- F-07 backend tests: 5/5 passed.
- F-07 frontend tests: 5/5 passed.
- Full backend suite: 113/113 tests passed across 10 test files.
- Full frontend suite: 38/38 tests passed across 7 test files.
- Frontend and backend builds completed successfully; backend typecheck passed.

These results establish the recorded test and build outcomes for `0aea2fb`; they do not establish that the final deployed candidate has passed persistence, restart, or production-runtime verification.

**Done** when the Requester-only read scope and counting rules are retained, the report uses existing persisted data, the planned acceptance scenarios and regression tests pass, and a teammate reviews the tested version. The recorded automated tests and manual UAT provide implementation evidence. Final deployed-candidate persistence and restart verification remain outstanding.