# F-07 — Decision summaries and reports

**Deliverable 2 Part C, draft for teammate review, 29 November 2026.** The [feature inventory](../../features.md) assigns FR-10, BR-09 and NFR-01–04 to F-07. It depends on persisted decisions and ordered F-04/F-05 history and the F-06 authorization scope.

## Requirements

**FR-10 — Decision summaries:** Authorized users can view summaries calculated from persisted decisions within their permitted scope.

**BR-09 — Report authorization:** A decision summary includes only records the requesting user is authorized to see.

The [SRS](../../srs.md) also specifies **NFR-01 — Reject unauthenticated access**, **NFR-02 — Enforce role and ownership**, **NFR-03 — Persist workflow data**, and **NFR-04 — Protect credentials and secrets**.

## Proposed UI, API and counting rules

Start with a Requester-only summary in My requests. Proposed endpoint: `GET /api/requests/mine/decision-summary`. Derive the owner from the authenticated session before aggregating. Display labeled counts for approvals, rejections and returns, including zeros, plus a total. Provide loading, error and retry states. The read does not write requests or events. A Reviewer summary requires a separately agreed read scope.

Count persisted APPROVED, REJECTED and RETURNED actions. Each recorded return counts once, even when the owner subsequently resubmits. RESUBMITTED and PENDING contribute zero review decisions. For a Sprint 1 final decision with recorded Reviewer and decision time but no events, count the stored approval or rejection once. The team must confirm these counting rules before implementation. Return only aggregate integers; individual reasons, request details and user credentials are unnecessary for this report.

## Acceptance criteria and planned tests

| AC | Test | Setup, action and expected outcome |
|---|---|---|
| F07-AC01 | F07-T01, API/database | Seed an approval, rejection and return → resubmit → return. Expect approved 1, rejected 1, returned 2 and total 4. An owner with no decisions receives four zeros. |
| F07-AC02 | F07-T02, API/database | Add another owner's identical outcomes and attempt to pass their owner ID. Counts stay within the authenticated owner's scope. Signed-out access returns 401, a Reviewer returns 403, and neither response exposes counts. |
| F07-AC03 | F07-T03, persistence | Add a legacy final decision without events and a current final decision with an event. Count each once, restart, and verify the same totals via a fresh session. |
| F07-AC04 | F07-T04, UI and response contract | Render the returned counts, including zero. Simulate failure and retry. Verify only agreed count fields appear in the API response and the UI recovers without mutation. |

**Done** when the team confirms counting and read scope, the report uses the existing persisted data, all four planned tests and regressions pass, and a teammate reviews the tested version. This checkpoint delivers the contract and test plan.
