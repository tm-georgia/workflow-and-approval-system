# Deliverable 2 migration and release plan

**Draft for teammate and database-operator review.** Candidate inspected: `cd463af1035ccf57a71ccb93feace735fe400c2f` (run #12, following superseded run #11). **Decision required:** approve an exact database change set and a separately authorized migration step before the first application revision is replaced. A new reviewed main commit and a new deployment run are required. Use the eventual main SHA for images, approvals, evidence and Part E.

## Why the current release stops

In `deploy/release.mjs`, `settings.schemaBase` is `ef521b600b3548449487df7eeda5f5cea076c4a1`. Lines 358–361 of the candidate run the following check before dispatching *any* build, publish or deploy mode.

```js
if (command('git', ['diff', '--name-only', settings.schemaBase, 'HEAD', '--', 'server/prisma/schema.prisma', 'server/prisma/migrations'])) {
  throw new Error('Schema changes need a separate reviewed migration plan.');
}
```

The comparison returns the schema and three added migration files. In the protected job the first affected step is **Build four release images locally**, before cloud authentication or upload. Approval and successful database migration cannot change a Git diff. The existing workflow goes from image publication directly to service rollout and has no job to run these migrations or prove their grants. [Release driver](../../../deploy/release.mjs) · [Deployment workflow](../../../.github/workflows/deploy.yml)

## Proposed change to the release procedure

1. Preserve the ordinary metadata-only path and the existing default refusal. Add a checked-in, peer-reviewed exception for this exact database state. Compare the **complete** migration and grant trees and final schema in Git against the reviewed objects below. Require the expected baseline and candidate ancestry, file modes and diff statuses. Include the grant directory in protection. Reject extra, removed, renamed or modified SQL, changes to earlier migrations, and schema drift. Use immutable reviewed values in the policy. A runtime flag, an arbitrary input SHA or simply advancing `schemaBase` would accept changes without proving what ran.
2. Split the protected release into image preparation, migration verification, then rollout. Build and publish the four images from the clean new main SHA with the existing provenance and immutable-tag checks. Publish the **operations** target from `server/Dockerfile` alongside backend, frontend and token-helper. Resolve and verify its registry digest, linux/amd64 image and revision label. The approved migration job must execute that exact operations digest. Keep the current main-only, concurrency, independent environment review and stale-main checks across stages. [Operations image contents](../../../server/Dockerfile)
3. Use the separately authorized operations identity to run the serial job against the target. The application deployer retains its existing permissions. Arrange a protected workflow dependency or an authenticated, operator-issued attestation that the deploy job validates **before either service replacement**. Use a separately approved identity/job for database work. The longer migration/review interval must allow fresh short-lived deployment authentication at rollout.
4. Bind the evidence to release SHA, run/attempt, reviewed manifest, operations digest, target project/instance/database, job executions and successful read-backs. Verify its trusted origin and target independently. Missing, failed, mismatched or replayed evidence stops rollout. If a later run finds the schema already applied, it still verifies the same history, checksums and effective grants and issues fresh evidence for that run.

### Exact change set

These are Git object IDs read from the candidate. They identify reviewed source bytes. The Prisma migration history uses its own SHA-256 checksums over the packaged SQL.

| Path under `server/prisma/` | Change from baseline | Candidate Git object |
|---|---|---|
| `schema.prisma` | Modified | `0ed7903c0c2d51274ffc2c0f95f4709785502ea5` |
| `migrations/20261128000000_review_event/migration.sql` | Added | `4f0d9431caded895525c55844092e4b3c232d005` |
| `migrations/20261128010000_return_resubmission/migration.sql` | Added | `f89dc686f5318181970fab8cdf245b54be4be5df` |
| `migrations/20261128020000_approval_reason/migration.sql` | Added | `32eca4ba1c7d4c0be36b7cb40f61bf3ab126a7fd` |
| `grants/review-event.sql` | Added | `f3a4e1bf7216c33a30fd081e2eb6436d82a36320` |
| `grants/resubmit.sql` | Added | `ccad5a8b0ae38c0946ea64bd9934df07284ab2de` |

The candidate tree IDs are `7c8d70d599d676a80c25f0aced3447acb23ca985` for migrations (including both Sprint 1 migrations and the lock file) and `1154fb3189e1590fee5fba6bf2cbcda7f754f15d` for grants.

## Operator sequence and evidence for release review

| Gate | Authorized procedure | Evidence required to proceed |
|---|---|---|
| 1. Identify target and recovery point | Confirm project `cpe334-workflow-approval-2026`, region `asia-southeast1`, Cloud SQL instance `workflow-db`, database `workflow`, schema `public`. Record current serving revisions/digests, usable backup and recovery owner. Inspect migration history for the two Sprint 1 migrations and any already-applied Sprint 2 prefix. Check legacy records and existing events for compatibility, particularly whitespace-only reasons if the event table already exists. Coordinate writes for cutover so the old backend cannot accept reasonless decisions during the switch. | Target identity, backup ID/time, serving revisions, matching migration history/checksums, no unresolved failures or unexpected migrations, and agreed cutover/recovery window. The historic `workflow-migrate-lcx8q` proves only the two Sprint 1 migrations. |
| 2. Run the migration | Pin `workflow-migrate` to the approved operations digest. Use the runbook’s Cloud SQL attachment, `workflow-operations` service account, pinned `workflow-migration-database-url` secret version and DB role `workflow_migrator`. One task, parallelism one, zero automatic retries. In `/app` run `npm run migrate -- --config prisma7.config.ts` (Prisma migrate deploy). | Sanitized execution ID, target, digest, secret **version reference**, actor, start/end time and successful exit. Obtain owner-side Prisma status and finished, non-rolled-back migration history with matching packaged checksums. |
| 3. Apply the grants | After the migrations succeed, use the migration owner and **same operations digest** to run each grant command below, in order. Keep existing Sprint 1 grants. Existing production identities and data require no seed or provisioning step. | Successful execution IDs or separately recorded exit codes for both files, bound to the target and digest. |
| 4. Verify the target before rollout | Verify enum labels, event table and its sequence, foreign keys, ordering index, and reason constraint in the catalog. Run the read-only privilege query below using the application's runtime identity on the same target. Check the original request grants as well. | Schema read-back, exact runtime role/database and expected booleans, plus the release-bound operations attestation. An exit code or historical local test alone cannot establish effective production privileges. |
| 5. Roll out and identify the serving build | Only after gates 1–4 pass, recheck current main, image provenance, existing service configuration, invoker IAM and rollback snapshots. Deploy backend, verify readiness/digest, then deploy frontend and verify its serving revision. | Existing release artifacts plus migration evidence. Require 200 for frontend and proxied health, 403 for direct backend health, 404 for the internal identity path, and exact full new SHA at both frontend `/version.json` and proxied `/api/version`. Record the subsequent authorized continuity and F-04/F-05/F-06 acceptance results against that build in Part E. |

**Migration order and effects.** Prisma applies only pending migrations in directory order.

1. `20261128000000_review_event` creates ReviewAction with REJECTED, ReviewEvent with a SERIAL id, request/actor foreign keys, a required nonempty reason, and the (requestId, occurredAt, id) index. It leaves old decisions intact.
2. `20261128010000_return_resubmission` adds RETURNED to RequestStatus and RETURNED/RESUBMITTED to ReviewAction. It allows null reason for resubmission and requires non-whitespace text for reviewer events.
3. `20261128020000_approval_reason` adds APPROVED to ReviewAction. Verify the final four action labels and all four request statuses. Earlier Sprint 1 decisions remain readable without invented events.

**Migration read-back.** In the operations image run `node node_modules/prisma/build/index.js migrate status --config prisma7.config.ts`. As the migration owner, obtain the following read-only result alongside the Cloud SQL connection identity. Compare successful rows with the five packaged SQL checksums, in order. Investigate any unfinished or rolled-back attempt before continuing.

```sql
SELECT current_database(), current_user, migration_name, checksum,
       started_at, finished_at, rolled_back_at
FROM public."_prisma_migrations"
ORDER BY started_at, migration_name;
```

**Grant commands for the approved operations job** (working directory `/app`).

```sh
node node_modules/prisma/build/index.js db execute --config prisma7.config.ts --file prisma/grants/review-event.sql
node node_modules/prisma/build/index.js db execute --config prisma7.config.ts --file prisma/grants/resubmit.sql
```

Run each only after the preceding command succeeds. The first grants SELECT/INSERT on ReviewEvent and USAGE on its sequence. The second grants UPDATE on Request.title and Request.description. [Event grants](../../../server/prisma/grants/review-event.sql) · [Resubmission grants](../../../server/prisma/grants/resubmit.sql)

**Effective privilege read-back.** Execute as `workflow_runtime` through a read-only verification connection. Preserve only target/role identifiers and booleans. Use a tool that returns SELECT results. Prisma `db execute` is used above to apply grant files.

```sql
SELECT current_database(), current_user,
  pg_get_serial_sequence('public."ReviewEvent"', 'id') AS event_id_sequence,
  has_table_privilege('public."ReviewEvent"', 'SELECT') AS event_read,
  has_table_privilege('public."ReviewEvent"', 'INSERT') AS event_append,
  has_sequence_privilege('public."ReviewEvent_id_seq"', 'USAGE') AS allocate_id,
  has_column_privilege('public."Request"', 'title', 'UPDATE') AS edit_title,
  has_column_privilege('public."Request"', 'description', 'UPDATE') AS edit_description,
  has_table_privilege('public."Request"', 'UPDATE') AS unrestricted_request_update,
  has_column_privilege('public."Request"', 'requesterId', 'UPDATE') AS change_owner,
  has_column_privilege('public."Request"', 'assignedReviewerId', 'UPDATE') AS reassign,
  has_table_privilege('public."ReviewEvent"', 'UPDATE') AS edit_event,
  has_table_privilege('public."ReviewEvent"', 'DELETE') AS delete_event,
  has_sequence_privilege('public."ReviewEvent_id_seq"', 'UPDATE') AS reset_sequence;
```

Expect database `workflow`, role `workflow_runtime`, sequence `public."ReviewEvent_id_seq"`, true for the five required privileges, and false for each remaining boolean. Confirm existing Request read/insert and status, reviewerId and decidedAt updates still work. The migration owner reads `_prisma_migrations`; the app role does not need access to it. [Deployment runbook §§12–13](../../labs/lab05/deployment.md) · [Release and recovery procedure](../../labs/lab05/issue07-automated-deployment.md)

## Local verification before implementation approval

Run from the candidate or reviewed successor worktree. These commands require only local tooling, locked dependencies and a disposable test database. The test runner creates its own loopback PostgreSQL cluster.

```powershell
git diff --raw --no-abbrev ef521b600b3548449487df7eeda5f5cea076c4a1 cd463af1035ccf57a71ccb93feace735fe400c2f -- server/prisma/schema.prisma server/prisma/migrations server/prisma/grants
git ls-tree cd463af1035ccf57a71ccb93feace735fe400c2f server/prisma/schema.prisma server/prisma/migrations server/prisma/grants
npm --prefix server ci
npm --prefix client ci
npm --prefix server run generate -- --config prisma7.config.ts
npm --prefix server run build
npm --prefix server test -- --restricted-review --smoke
npm --prefix server test
npm --prefix client test
npm --prefix client run build
```

For Prisma generation supply a loopback-only placeholder DATABASE_URL if required by the config. Record the actual SHA, commands, pass/fail/skip counts, restricted-role output and built-server restart result. The restricted suite uses a filtered set of F-04/F-05 tests, then exercises persisted history and filtered owner retrieval across restart. Keep full-suite results separate. [Isolated runner](../../../server/scripts/test-local.mjs) · [F-05 verification](F-05-verification.md)

**Rehearse the upgrade path.** On a disposable PostgreSQL 17 instance, create the original two-migration schema with synthetic Sprint 1 decisions and representative owners. Run the proposed operations image against it as the migration owner. Execute gates 2–4, verify all legacy rows and metadata and exercise approve, reject, return → resubmit, owner-only history and status filtering as the runtime role. Retry the same migration/grants and compare records and event counts. Use this rehearsal to confirm old-version compatibility during transition. The fresh-cluster test suite alone does not simulate upgrading a populated Sprint 1 database.

For the pre-implementation rehearsal, build the local image from a checkout of the inspected candidate with `docker build --platform=linux/amd64 --target operations -f server/Dockerfile -t workflow-operations:d2-rehearsal ./server`. Use an isolated Docker network and disposable volume shared only with the rehearsal database. Compare the operations image’s packaged migration checksums with `_prisma_migrations`. Repeat the rehearsal using the final reviewed source before releasing it.

**Test the release change before merge.** In disposable fixtures exercise the unchanged baseline, the exact manifest, an extra migration, an altered prior migration, a changed grant and a schema-only edit. Expect only the two reviewed source states to pass the source guard. With valid source, simulate missing/failed evidence, wrong target, SHA/digest mismatch, stale main and repeated evidence from a previous run. Assert that none can reach the service-replacement call. A matching, trusted receipt permits the mocked rollout in backend/frontend order. Run the repository release/environment tests with installed helper dependencies (`npm --prefix deploy/token-helper ci`, then `node --test deploy/test/*.test.mjs`).

**Failure and recovery.** If a migration fails or history differs, retain the execution output and keep rollout closed. The database operator determines the actual applied prefix before proposing remediation. If grant or privilege verification fails, correct the discrepancy under review, reapply the exact reviewed grants where appropriate and repeat read-back. Keep the existing application serving only while compatible. After new enum values have been written, an old Prisma client may fail to read those rows. Prefer a compatible roll-forward or a reviewed application rollback after a compatibility check. Database restoration requires a separate recovery decision that accounts for writes since the backup.

**Review status.** Only the source diff, object IDs and repository procedure were inspected for this plan. The proposed release checks, upgrade rehearsal, production migrations, grant read-back and rollout need their own execution evidence. Rerunning #12 would still execute the release driver at `cd463af`. Implement the reviewed procedure through a new commit on main and identify the resulting new deployment run and running SHA in Part E.
