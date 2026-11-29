import { isDeepStrictEqual } from 'node:util';
import { createPublicKey, verify } from 'node:crypto';

export const baseline = 'ef521b600b3548449487df7eeda5f5cea076c4a1';
export const candidate = 'cd463af1035ccf57a71ccb93feace735fe400c2f';
const paths = ['server/prisma/schema.prisma', 'server/prisma/migrations', 'server/prisma/grants'];
const migrationTree = '7c8d70d599d676a80c25f0aced3447acb23ca985';
const grantsTree = '1154fb3189e1590fee5fba6bf2cbcda7f754f15d';
const reviewedObjects = [
  '040000 tree ' + grantsTree + '\tserver/prisma/grants',
  '040000 tree ' + migrationTree + '\tserver/prisma/migrations',
  '100644 blob 0ed7903c0c2d51274ffc2c0f95f4709785502ea5\tserver/prisma/schema.prisma',
].join('\n');

export function databasePolicy(run) {
  run('git', ['merge-base', '--is-ancestor', baseline, 'HEAD']);
  if (!run('git', ['diff', '--name-only', baseline, 'HEAD', '--', ...paths])) {
    if (run('git', ['merge-base', candidate, 'HEAD']) === candidate) throw new Error('Refusing a database schema downgrade.');
    return 'baseline';
  }
  run('git', ['merge-base', '--is-ancestor', candidate, 'HEAD']);
  if (run('git', ['ls-tree', 'HEAD', ...paths]).replaceAll('\r\n', '\n') !== reviewedObjects) {
    throw new Error('Schema changes need a separate reviewed migration plan.');
  }
  return 'deliverable-2';
}

export const target = 'cpe334-workflow-approval-2026:asia-southeast1:workflow-db/workflow/public';
export function receiptBinding(context, images, platformImage) {
  return { release: context.tag, target, schemaBlob: '0ed7903c0c2d51274ffc2c0f95f4709785502ea5',
    migrationTree, grantsTree, operations: images.operations, platformImage };
}

// A failed, revoked or absent read-back must stop before the first service operation.
export async function withDatabaseApproval(policy, lookup, rollout) {
  if (policy === 'baseline') return rollout();
  if (policy !== 'deliverable-2') throw new Error('Unrecognized release database policy.');
  const receipt = await lookup();
  if (!receipt) throw new Error('Missing authenticated migration evidence. Service replacement blocked.');
  return rollout(receipt);
}

const prefix = 'D2 migration evidence\n';
export function operatorReceipt(comments, operatorId, binding, publicKeyDer) {
  if (!/^[1-9]\d*$/.test(operatorId ?? '')) throw new Error('Configure the authorized database operator ID.');
  const key = createPublicKey({key: Buffer.from(publicKeyDer, 'base64'), format:'der', type:'spki'});
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('An Ed25519 operator public key is required.');
  const matches = [];
  for (const comment of comments) {
    if (comment.user?.type !== 'User' || String(comment.user.id) !== operatorId ||
        !comment.body?.replaceAll('\r\n', '\n').startsWith(prefix)) continue;
    const envelope = JSON.parse(comment.body.replaceAll('\r\n', '\n').slice(prefix.length));
    const bytes = Buffer.from(envelope.payload, 'base64');
    const record = JSON.parse(bytes.toString('utf8'));
    if (record?.binding?.release !== binding.release) continue;
    if (!verify(null, bytes, key, Buffer.from(envelope.signature, 'base64'))) throw new Error('Invalid operator signature.');
    const evidence = record.executions;
    if (!isDeepStrictEqual(record.binding, binding) || record.status !== 'passed' ||
        !isDeepStrictEqual(record.checks, ['backup-ready', 'five-checksums', 'catalog', 'event-grants', 'resubmit-grants', 'runtime-readback']) ||
        !evidence || !['migration','eventGrant','resubmitGrant','history','runtime'].every(
          key => typeof evidence[key] === 'string' && /^workflow-[a-z0-9-]{1,53}-[a-z0-9]{5}$/.test(evidence[key])) ||
        !Number.isSafeInteger(comment.id)) throw new Error('Invalid operator evidence for this release.');
    matches.push({ operatorId, commentId: comment.id, signature: envelope.signature, payload: envelope.payload,
      binding, status: 'passed', checks: record.checks,
      executions: Object.fromEntries(['migration','eventGrant','resubmitGrant','history','runtime'].map(key => [key, evidence[key]])) });
  }
  if (matches.length > 1) throw new Error('Ambiguous operator evidence.');
  return matches[0];
}

// GitHub authenticates the comment author. Only the protected environment supplies the trusted numeric user ID.
export async function readReceipt(context, images, platform, env, request = fetch) {
  const comments = [];
  for (let page = 1; ; page++) {
    const url = 'https://api.github.com/repos/tm-georgia/workflow-and-approval-system/commits/' + context.sha +
      '/comments?per_page=100&page=' + page;
    const response = await request(url, { headers: { Authorization: 'Bearer ' + env.GH_TOKEN,
      Accept: 'application/vnd.github+json' }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Could not read GitHub operator evidence.');
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.some(row => row.commit_id !== context.sha)) throw new Error('Unexpected commit evidence.');
    comments.push(...rows);
    if (rows.length < 100) break;
  }
  return operatorReceipt(comments, env.D2_OPERATOR_ID, receiptBinding(context, images, platform), env.D2_OPERATOR_PUBLIC_KEY);
}
