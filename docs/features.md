# Part B — Feature Inventory

The inventory describes the departmental purchase workflow and its integrated product feature baseline at `82a6890`, which contains F-01 through F-07. Subsequent staging changes are tracked separately so that operational utilities are not confused with product features. PR #75 later merged a one-time UAT account provisioning utility into `sprint-staging` at `7073cb0`; this utility is an operational change and is not an additional product feature.

Historical checkpoints and test execution records are retained separately in the [matrix](traceability.md), which identifies the version and environment for each executed check.

| ID | Feature | Requirements | Sprint | Dependencies and completion outcome |
|---|---|---|---|---|
| F-01 | Sign in/out and retrieve current identity | FR-01, NFR-01, NFR-02, NFR-04 | Sprint 1 | Seeded accounts and database. User session identity is enforced by the API. |
| F-02 | Submit a request and view its own status | FR-02, FR-03, BR-01, BR-02, BR-05, NFR-01–03 | Sprint 1 | F-01. Save a Pending request under the signed-in Requester and retrieve only that Requester's records. |
| F-03 | Review assigned pending requests and approve/reject | FR-04–06, BR-03–06, NFR-01–03 | Sprint 1 | F-01, F-02, PostgreSQL. Save status, deciding Reviewer, and decision time; reject unauthorized/self/repeated decisions. |
| F-04 | Save decision reasons and ordered review history | FR-07, BR-07, NFR-01–04 | Sprint 2 | Integrated. Assigned Reviewers approve or reject with a nonblank reason. The owner reads the trimmed reason with the event. |
| F-05 | Return a request and allow owner correction/resubmission | FR-08, BR-07, BR-08, NFR-01–03 | Sprint 2 | Integrated. Return requires a reason. Owner resubmission preserves request identity, assignment and earlier F-04/F-05 events. |
| F-06 | Filter authorized request lists | FR-09, BR-02, NFR-01–03 | Sprint 3 | Requester current-status filter integrated on the owner list. All statuses clears it. Further fields and Reviewer filtering await scope agreement. |
| F-07 | Provide decision summaries and reports | FR-10, BR-09, NFR-01–04 | Sprint 3 | Integrated. Requesters can view approved, rejected, returned, and total decision counts for their own requests. The API enforces authenticated Requester access and rejects Reviewer and unauthenticated access. Legacy approvals and rejections without history events are included exactly once. |

## Cross-cutting responsibilities

| Responsibility | Requirements | Sprint and verification |
|---|---|---|
| Authentication and secret handling | FR-01, NFR-01, NFR-04 | Sprint 1 F-01; valid/invalid login, logout, current identity, protected access, and configuration inspection. |
| Backend role, assignment, ownership, and self-approval enforcement | BR-02–06, BR-08–09, NFR-02 | F-01–F-07 have API access checks. F-07 summary access is restricted to authenticated Requesters and counts only their own records. |
| Persistent requests and decisions | FR-02, FR-06–08, NFR-03 | F-02/F-03 write/read and restart checks, F05-T03 retained event history and F06-T05 filtered retrieval after restart. |
| Reproducible setup and synthetic accounts | NFR-03/NFR-04 | Sprint 1 README, migrations, seed procedure, and local build/test evidence. |

## Coverage and scope decisions

The department uses one approval stage and one server-designated Reviewer. CHG-001 extends F-02 with acknowledgement and retry after a failed history read. DEF-001 keeps long purchase text readable in the Requester and Reviewer workspaces.

The F-01/F-02 contracts retain their retrospective-history disclosure. Sprint 2 and Sprint 3 contracts and their planned tests are indexed in the [matrix](traceability.md).

The one-time UAT account provisioning utility introduced through PR #75 is maintained as an operational task separate from the F-01–F-07 product feature inventory. Its inclusion in staging does not establish that the utility has been executed or that production accounts have been modified.