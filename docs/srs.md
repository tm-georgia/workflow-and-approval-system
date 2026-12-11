# Part A — Software Requirements Specification

## 1. Stakeholder problem and context

A department needs a reliable way to approve internal purchase requests. Requesters submit purchase details and check the result. An authorized Reviewer examines assigned requests and records a decision. The system replaces approval decisions scattered across messages with a controlled, persistent workflow.

The selected context is **departmental purchase requests**. A request has a title for the purchase and a description for its purpose and details. This is one bounded example of the funding, purchase, travel, reimbursement, or similar workflow in Theme 5.

## 2. Actors

- **Requester:** signs in, submits a request, and views only their own requests and statuses.
- **Reviewer:** signs in and reviews only requests assigned or authorized to them.
- **Application operator:** configures and runs the application and database. In-app account administration is excluded from this checkpoint.

## 3. Scope and workflow decisions

The three-sprint product baseline covers authentication, submission, review, recorded decisions, reasons and history, return/resubmission, filtering, and decision summaries.

- **Sprint 1:** login/logout/current identity; Requester submission and retrieval; assigned Reviewer queue; approve/reject; persist status, deciding Reviewer, and decision time; enforce access, ownership, pending-only, and no-self-approval rules.
- **Sprint 2:** record decision reasons and an ordered decision history; return a request for changes; let its owner revise and resubmit it while retaining prior events.
- **Sprint 3:** filter authorized requests and provide decision summaries/reporting; integrate and harden the complete product.

The department uses **one approval stage and one server-designated Reviewer**. Each new request stores its assignment. The owner can correct the title and description only after the Reviewer returns the request with a reason. Resubmission sends the same request back to the same queue. Sprint 1 decisions remain readable with the recorded outcome, Reviewer and time. Sprint 2 adds reasons and ordered events to subsequent decisions.

## 4. Exclusions

- Self-registration, password recovery, email verification, and advanced in-app account administration.
- Real payment processing, external messaging, and external APIs.
- Docker, CI/CD, and GCP deployment for Deliverable 1; these are Lab 5 work.
- A separate cloud staging environment.
- One-time operational UAT account provisioning as part of the normal product workflow or automatic production deployment.

## 5. Functional requirements

### Sprint 1

- **FR-01 — Authentication and identity:** A user can sign in with valid credentials, sign out, and retrieve the identity and role of the signed-in account.
- **FR-02 — Submit request:** An authenticated Requester can submit a request with a non-empty title and description. The server derives the Requester identity and saves the request as PENDING.
- **FR-03 — View own requests:** An authenticated Requester can retrieve their own requests and statuses. Another Requester's records are not returned.
- **FR-04 — View review queue:** An authenticated assigned Reviewer can retrieve eligible pending requests in the department scope.
- **FR-05 — Approve or reject:** An assigned Reviewer can approve or reject an eligible PENDING request.
- **FR-06 — Retrieve recorded decision:** A saved decision remains available on later retrieval and records its status, deciding Reviewer, and decision time.

### Sprint 2

- **FR-07 — Decision reasons and history:** The system records the reason for each review decision and provides an ordered history of review actions to authorized users.
- **FR-08 — Return and resubmit:** A Reviewer can return a request with a reason; its owner can revise and resubmit it. Earlier review events remain available.

### Sprint 3

- **FR-09 — Filter requests:** A user can filter only the requests they are authorized to view using agreed status/workflow fields.
- **FR-10 — Decision summaries:** An authenticated Requester can view decision summaries calculated from persisted decisions for their own requests.

## 6. Business rules

- **BR-01 — Initial state:** A newly submitted request starts in PENDING.
- **BR-02 — Requester ownership:** A Requester can retrieve only their own requests. Ownership is derived from the authenticated session.
- **BR-03 — Reviewer permission:** Only an authenticated Reviewer may use review operations; the Reviewer must also be assigned or authorized for the request.
- **BR-04 — Pending-only decision:** Approve/reject is allowed only while a request is PENDING. Repeated or competing decisions cannot overwrite the first result.
- **BR-05 — Assigned Reviewer:** The server assigns each new request to the designated seeded Reviewer. The client cannot choose or change the assignment. Unassigned requests are not reviewable.
- **BR-06 — No self-approval:** A request's owner cannot approve or reject that request, even if the owner is later given a Reviewer role.
- **BR-07 — Decision reason:** In Sprint 2, each approve, reject, or return action must include a non-empty reason that is saved with its history event.
- **BR-08 — Return/resubmission ownership:** Only the request owner may revise and resubmit a request in the returned state; only an authorized Reviewer may return it.
- **BR-09 — Report authorization:** A decision summary includes only records the requesting user is authorized to see.

## 7. Non-functional requirements

- **NFR-01 — Reject unauthenticated access:** A protected API request without a valid session returns HTTP 401 and no protected request data. Verify with API tests.
- **NFR-02 — Enforce role and ownership:** Forbidden role, assignment, ownership, and self-approval operations return HTTP 403 and do not mutate data. Verify with API/database tests.
- **NFR-03 — Persist workflow data:** After submission or decision, the saved result can be read back from PostgreSQL after a new request and application restart. Verify with integration/smoke tests.
- **NFR-04 — Protect credentials and secrets:** Passwords are stored as hashes; real secrets are absent from Git, client bundles, and API responses. Verify with tests and repository/configuration inspection.

## 8. Assumptions and decisions

| ID | Decision | Resolution |
|---|---|---|
| AD-01 | Theme context | Departmental purchase requests, using the existing title and description fields. |
| AD-02 | Reviewer assignment | One designated seeded Reviewer is authorized for the department scope; the server stores the assignment. |
| AD-03 | Approval stages | One Reviewer decision is the complete approval chain for this bounded context; multi-stage approval is excluded from this baseline. |
| AD-04 | Pending edits | A Requester cannot edit a pending request. Sprint 2 return/resubmission permits owner corrections. |
| AD-05 | Decision reasons/history | The overall product records reasons and ordered history in Sprint 2. Sprint 1 stores outcome, Reviewer identity, and timestamp. |
| AD-06 | Authentication | Password hashes and an HTTP-only JWT cookie are used; see the System-Level SDS. |
| AD-07 | Demo data | Seeded Requester and Reviewer accounts use synthetic local-only credentials. |

## 9. Implementation status

The integrated product feature baseline at commit `82a6890` contains F-01–F-07. F-01–F-05 support authentication, request submission, approval and rejection, decision reasons, ordered review history, return and resubmission. F-06 provides the Requester with a current-status filter on their own request list. Clearing the filter restores all their requests.

F-07 is integrated in both the frontend and backend. Authenticated Requesters can view approved, rejected, returned and total decision counts for their own requests. The API restricts access to the Requester role and rejects unauthenticated users and Reviewers. Legacy approvals and rejections without corresponding history events are included exactly once in the summary.

Automated verification was subsequently completed on local commit `0aea2fb`. The full backend test suite passed **113/113 tests across 10 test files**, and the full frontend test suite passed **38/38 tests across 7 test files**, giving **151/151 passing tests** in total. The frontend production build and backend production build also completed successfully; the backend build included TypeScript type checking. These results document local test and build execution and do not, by themselves, establish that the final deployed production candidate has passed verification.

The latest staging merge commit is `7073cb0`, which includes PR #75 and its one-time UAT account provisioning utility. This is an operational account-provisioning change, not an additional F-01–F-07 product feature. The utility is intended for a separately controlled operational task; its inclusion in staging does not establish that it has been executed or that production accounts have been modified.

The implementation and automated tests are recorded in the source repository. The [traceability matrix](traceability.md) records execution evidence and the version tested separately for each requirement.

**Approved baseline maintenance.** DOC-001 revised the F-02 contract before CHG-001 implementation. A saved purchase could appear to have failed when the following history read failed. The approved revision preserves the submission acknowledgement and lets the owner retry the read without creating another purchase. F-02 AC-06–AC-11 extend FR-02/FR-03. PR #52 integrated the change at `5328f22`. DEF-001 corrected long text overflow in both workspaces (PR #45, `7df0cc6`). These changes preserve the original workflow and AD-01–AD-07. The F-01/F-02 contracts retain their original retrospective timing. [F-02 contract and revision history](sprints/sprint-1/F-02-requester.md)