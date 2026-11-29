# Deliverable 2 migration rehearsal and production handoff

**29 November 2026 · Local verification.** Tested on `docs/deliverable-2-migration-plan` at `cd463af1035ccf57a71ccb93feace735fe400c2f` with uncommitted release changes. The approved [migration plan](deliverable-2-migration-release-plan.md) remains the design record. The tested operations and backend images were local Docker images. A production execution and final deployed SHA are outstanding.

## Upgrade result

PostgreSQL 17.12 started in a disposable container with no published port, an in-memory data directory and loopback shared only with the rehearsal containers. An owner had one PENDING request and one APPROVED decision, both created using the original two-migration database. The preflight verified the two applied checksums. The operations image then applied the three pending migrations in order, followed by `review-event.sql` and `resubmit.sql`. All five finished history rows matched the packaged SQL bytes. The observed SHA-256 values were:

| Migration | SHA-256 |
|---|---|
| 20261107063128_init | `93de5ba15b90ec89d9946d44c49772caecc5141c5eb3571bc69baf852ffeb4d3` |
| 20261112000000_reviewer_assignment | `669610ddb9cf4352ca02d257d8507b64758759b20674c3979002d29ff999301a` |
| 20261128000000_review_event | `dca931aa412a6102ffbf8472ce7c86f0109be64f9b484ea50da7e8844b8ec39a` |
| 20261128010000_return_resubmission | `ad452f2b6b514cd224fa0303f7dfb46d335d73db1d99a160c79e7bb62ea8d210` |
| 20261128020000_approval_reason | `700bc8602e538bbdf8067fee9750f0578d236fb0c864efb4cca7ae24a723e1f1` |

Both original rows matched their complete pre-upgrade snapshots. The Sprint 1 backend built from historical release `44a3fda` retrieved the owner's APPROVED and PENDING requests on the upgraded database before Sprint 2 writes. The new backend retrieved the legacy approval with empty event history. As `workflow_runtime`, it returned, edited, resubmitted and approved the pending request, and rejected a new request. The owner-only Approved filter excluded the other Requester's view. The four new events had distinct generated IDs. A second migration/grant pass found no pending migrations and preserved every request and event.

Runtime read-back confirmed SELECT/INSERT on ReviewEvent, USAGE on its ID sequence, and exactly five updatable Request columns: `decidedAt`, `description`, `reviewerId`, `status`, `title`. Broad request UPDATE, event UPDATE/DELETE and resetting the sequence were false. Local operations image ID: `sha256:4ec030f802c8fbc412f974508eededb053611c85fe8b31ea67ecbc974e29841e`. Local backend image ID: `sha256:e1248f666d993d91bab0005609df883b89c924bd7a5e04e196120148b1b1071b`.

## Commands and results

Commands ran from the worktree root. The first rehearsal showed that Windows checkout line endings produced different packaged SHA-256 values from Linux. The final rehearsal used LF for tracked migration and grant SQL, verified byte-for-byte against their original Git blobs. If historical production checksums differ, stop at preflight and reconcile the actual artifacts with the operator before proceeding.

| Command | Actual result |
|---|---|
| `npm.cmd --prefix server ci --no-audit --no-fund`, `npm.cmd --prefix client ci --no-audit --no-fund`, `npm.cmd --prefix deploy/token-helper ci --no-audit --no-fund` | Installed locked dependencies. |
| `$env:DATABASE_URL='postgresql://unused@127.0.0.1:1/unused'; npm.cmd --prefix server run generate -- --config prisma7.config.ts` | Prisma Client 7.10.1 generated. |
| `npm.cmd --prefix server run build`, `npm.cmd --prefix client run build` | Both production builds and TypeScript checks passed. |
| `npm.cmd --prefix server test` | 108 passed, 0 failed, 0 skipped. |
| `npm.cmd --prefix client test` | 33 passed, 0 failed, 0 skipped. |
| `npm.cmd --prefix server test -- --restricted-review --smoke` | 17 passed, 0 failed, 43 filtered skips. Built HTTP checks passed, including F05-T03 and F06-T05 after restart. |
| `npm.cmd --prefix deploy/token-helper test` | Helper build passed and 22 tests passed, zero failed or skipped. |
| `node --test deploy/test/*.test.mjs` | Final resumed run had 233 passed, 0 failed, 0 skipped, including signed receipts, the signing helper, paginated lookup and real Git deletion/rename/mode fixtures. An earlier invocation overlapped the helper build and could not load its generated config module. Initial deletion fixtures also failed in setup because they required a worktree. Final fixtures use the disposable bare index. |
| `node deploy/test/rehearse-upgrade.mjs` | Populated Sprint 1 upgrade, old/new backend reads, runtime writes, privilege read-back and retry passed. |
| `git diff --check` | Passed. |

The two Docker builds and the historical compatibility image were prepared locally as follows. The `.local` directory existed from the isolated tests.

```powershell
docker build --platform=linux/amd64 --target operations -f server/Dockerfile -t workflow-operations:d2-rehearsal ./server
docker build --platform=linux/amd64 --target production -f server/Dockerfile -t workflow-backend:d2-rehearsal ./server
git archive --format=tar -o .local/sprint1-backend.tar 44a3fdaf0e3e056bc717f64c78c18a9cea53bc05:server
node -e "const fs=require('node:fs'); require('node:child_process').execFileSync('docker',['build','--platform=linux/amd64','--target','production','-f','Dockerfile','-t','workflow-backend:d2-sprint1','-'],{input:fs.readFileSync('.local/sprint1-backend.tar'),stdio:['pipe','inherit','inherit']});"
node deploy/test/rehearse-upgrade.mjs | Tee-Object -FilePath .local/d2-upgrade-final.log
node --test deploy/test/*.test.mjs | Tee-Object -FilePath .local/d2-release-tests-resumed.log
```

The server logs are under `.local/verification/2026-11-29T10-55-11-079Z-1fbf8b69/` (full suite) and `.local/verification/2026-11-29T10-56-00-389Z-ccae7b34/` (restricted/restart). Release tests used an isolated Git object store. Changing the schema, an old migration, any Sprint 2 migration, either grant, adding a migration or grant, deleting or renaming a grant, or changing its executable mode caused rejection. The baseline state and exact reviewed descendant both passed. A matching tree with incorrect candidate ancestry was refused. Reverting a descendant to the pre-upgrade schema also failed. Missing, failed, stale, mismatched, incorrectly signed or unauthorized operator evidence kept the rollout callback closed. The signing helper produced an accepted receipt, tampering invalidated the signature, and GitHub lookup paginated through unrelated comments.

## Handoff for the new main release

1. **Configure reviewer and operator identities.** Keep the existing protected `lab5-production` reviewer rules and restricted cloud deployer. Configure `D2_MIGRATION_OPERATOR_ID` in that environment with the numeric GitHub user ID of the separately authorized database operator. Configure `D2_MIGRATION_OPERATOR_PUBLIC_KEY` in the same environment with the operator’s approved Ed25519 SPKI public key encoded as base64 DER. The operator retains the private PEM key outside the repository and CI. The implementation uses a signed receipt transported by a GitHub commit comment. Team review must confirm the operator identity and public key. That operator must be able to post a commit comment in this repository. The runtime role and application deployer receive no migration-owner credentials. Integrate the reviewed changes and use a **new main SHA and run**. An attempt pinned to `cd463af` contains the previous guard.
2. **Match the published image and target.** After image publication, obtain `operations-binding.json` from the run's image artifact or job summary. The implemented publisher requires a linux/amd64 image and matching revision label. Production publication and registry evidence remain pending. The binding records both the registry reference and its resolved platform image. Set the serial operations job to the exact `platformImage` digest; record the resolved job configuration and actual execution image. Check project `cpe334-workflow-approval-2026`, region `asia-southeast1`, instance `workflow-db`, database `workflow` and schema `public`. Capture a usable backup ID/time, previous serving revisions and the agreed write window. Use the operations service account, Cloud SQL attachment, one task, one worker, zero retries, and the approved numeric secret versions. [Lab 5 deployment procedure](../../labs/lab05/deployment.md)
3. **Migrate and verify.** From `/app` in that image, run the following steps serially with the migration-owner connection. Capture each execution ID, successful exit, database identity, effective image digest, target and sanitized output. Preflight checks the existing migration prefix and packaged checksums. Stop for operator review on any discrepancy or partial failure.

   ```sh
   node scripts/verify-release-db.mjs preflight
   npm run migrate -- --config prisma7.config.ts
   node node_modules/prisma/build/index.js migrate status --config prisma7.config.ts
   node node_modules/prisma/build/index.js db execute --config prisma7.config.ts --file prisma/grants/review-event.sql
   node node_modules/prisma/build/index.js db execute --config prisma7.config.ts --file prisma/grants/resubmit.sql
   node scripts/verify-release-db.mjs history
   ```

4. **Verify as the runtime identity.** With the same image and target, use the runtime connection to execute `node scripts/verify-release-db.mjs runtime`. Retain role, database, exact editable columns and privilege booleans. The owner-side results must show five matching checksums and the expected catalog. Keep full operator records in the controlled operations log and share only sanitized identifiers.
5. **Attest to the specific run.** Save the JSON below as `.local/operator-payload.json` after independently verifying the execution results. Sign it using the approved private PEM key, then post the generated text verbatim as one GitHub **commit comment on the full new release SHA**. Replace the empty binding object with the complete published binding and replace each placeholder with its successful Cloud Run execution name. Keep the check names and order exactly as shown. Do not include Markdown fences, credentials or raw logs in the comment.

   ```text
   {"binding":{},"status":"passed","checks":["backup-ready","five-checksums","catalog","event-grants","resubmit-grants","runtime-readback"],"executions":{"migration":"<migration execution>","eventGrant":"<event grant execution>","resubmitGrant":"<resubmit grant execution>","history":"<history verification execution>","runtime":"<runtime verification execution>"}}
   ```

   Sign the completed payload with the following local command.

   ```powershell
   node deploy/sign-database-receipt.mjs .local/operator-payload.json '<approved-private-PEM-path>' .local/operator-comment.txt
   ```

   The helper creates a new file containing the first line `D2 migration evidence`, followed by `{"payload":"<base64 JSON bytes>","signature":"<base64 Ed25519 signature>"}`. Post that entire generated file. Keep the private key outside CI. The environment public-key value is derived from the approved PEM using Node’s `createPublicKey` and `export({type:'spki',format:'der'}).toString('base64')`. Verify the public-key fingerprint during team review.

   The rollout job can wait up to two hours after environment approval. It checks the current main SHA and fetches the authenticated author's comment from GitHub before acquiring fresh cloud authorization. It validates the comment again against the registry-resolved operations image before inspecting or replacing services. A rerun needs a fresh binding for its run attempt. The evidence artifact records the comment ID, signed payload and execution IDs. Database success is attested by the authorized operator; the application deployer does not query production SQL.
6. **Verify the serving build.** Verify backend and frontend ready revisions, image digests, IAM, traffic and rollback snapshots. Expect frontend root and proxied health 200, direct backend health 403, internal identity path 404. Compare the complete `releaseSha` at both `/version.json` and `/api/version` with the new main SHA. Record the reviewed F-04/F-05/F-06 checks and Part A continuity on that same candidate in the deliverable. If verification fails after new enum values have been written, review compatibility before switching traffic back. Local compatibility evidence covers legacy rows before new writes.
