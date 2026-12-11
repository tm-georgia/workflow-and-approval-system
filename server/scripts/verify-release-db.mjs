// Read-only evidence from the operations image. Log identifiers, checksums and permissions only.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const names = ['20261107063128_init', '20261112000000_reviewer_assignment', '20261128000000_review_event',
  '20261128010000_return_resubmission', '20261128020000_approval_reason'];

async function verifyHistory(client, preflight) {
  const {rows} = await client.query('SELECT migration_name, checksum, finished_at, rolled_back_at FROM public."_prisma_migrations" ORDER BY started_at, migration_name');
  assert.ok(rows.length >= 2 && rows.length <= names.length);
  assert.deepEqual(rows.map(row => row.migration_name), preflight ? names.slice(0,rows.length) : names);
  for (const row of rows) {
    assert.ok(row.finished_at && !row.rolled_back_at);
    const bytes = readFileSync(new URL('../prisma/migrations/' + row.migration_name + '/migration.sql', import.meta.url));
    const lfChecksum = createHash('sha256').update(bytes).digest('hex');
    const crlfBytes = Buffer.from(bytes.toString('utf8').replace(/\r?\n/g, '\r\n'));
    const crlfChecksum = createHash('sha256').update(crlfBytes).digest('hex');
    assert.ok(
      row.checksum === lfChecksum || row.checksum === crlfChecksum,
      `Migration checksum mismatch for ${row.migration_name}`
    );
  }
  if (preflight) {
    console.log(JSON.stringify({verifiedAppliedPrefix: rows.map(row => row.migration_name)}));
    return;
  }
  const catalog = await client.query(`SELECT enum_range(NULL::public."ReviewAction")::text AS actions,
    enum_range(NULL::public."RequestStatus")::text AS statuses,
    pg_get_indexdef('public."ReviewEvent_requestId_occurredAt_id_idx"'::regclass) AS ordering,
    (SELECT count(*)::int FROM pg_constraint WHERE conrelid='public."ReviewEvent"'::regclass
      AND contype='f' AND confdeltype='r' AND convalidated AND confrelid IN ('public."User"'::regclass,'public."Request"'::regclass)) AS foreign_keys,
    (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='public."ReviewEvent"'::regclass
      AND conname='ReviewEvent_action_reason_check' AND convalidated) AS reason_rule`);
  const row = catalog.rows[0];
  assert.equal(row.actions, '{REJECTED,RETURNED,RESUBMITTED,APPROVED}');
  assert.equal(row.statuses, '{PENDING,APPROVED,REJECTED,RETURNED}');
  assert.match(row.ordering, /\("requestId", "occurredAt", id\)/);
  assert.equal(row.foreign_keys, 2);
  assert.match(row.reason_rule, /RESUBMITTED/);
  assert.ok(row.reason_rule.includes('[^[:space:]]'));
  console.log(JSON.stringify({migrations: rows.map(({migration_name,checksum}) => ({migration_name,checksum})), catalog:row}));
}

async function verifyRuntime(client) {
  const result = await client.query(`SELECT pg_get_serial_sequence('public."ReviewEvent"', 'id') AS sequence,
    has_table_privilege('public."ReviewEvent"', 'SELECT') AS read_event,
    has_table_privilege('public."ReviewEvent"', 'INSERT') AS insert_event,
    has_sequence_privilege('public."ReviewEvent_id_seq"', 'USAGE') AS use_sequence,
    has_table_privilege('public."Request"', 'SELECT') AS read_request,
    has_table_privilege('public."Request"', 'INSERT') AS create_request,
    has_table_privilege('public."Request"', 'UPDATE') AS broad_update,
    has_any_column_privilege('public."ReviewEvent"', 'UPDATE') AS edit_event,
    has_table_privilege('public."ReviewEvent"', 'DELETE') AS delete_event,
    has_sequence_privilege('public."ReviewEvent_id_seq"', 'UPDATE') AS reset_sequence,
    (SELECT array_agg(attname::text ORDER BY attname) FROM pg_attribute
      WHERE attrelid='public."Request"'::regclass AND attnum>0 AND NOT attisdropped
      AND has_column_privilege(attrelid, attnum, 'UPDATE')) AS editable`);
  assert.deepEqual(result.rows[0], {sequence:'public."ReviewEvent_id_seq"', read_event:true,
    insert_event:true, use_sequence:true, read_request:true, create_request:true, broad_update:false,
    edit_event:false, delete_event:false, reset_sequence:false, editable:['decidedAt','description','reviewerId','status','title']});
  console.log(JSON.stringify(result.rows[0]));
}

const mode = process.argv[2];
assert.ok(['preflight','history','runtime'].includes(mode));
const client = new pg.Client({connectionString:process.env.DATABASE_URL});
try {
  await client.connect();
  await client.query('BEGIN READ ONLY');
  const {rows} = await client.query('SELECT current_database() AS db, current_user AS role');
  assert.deepEqual(rows[0], {db:'workflow', role:mode === 'runtime' ? 'workflow_runtime' : 'workflow_migrator'});
  console.log(JSON.stringify(rows[0]));
  if (mode === 'runtime') await verifyRuntime(client);
  else await verifyHistory(client, mode === 'preflight');
  await client.query('COMMIT');
} finally {
  await client.end();
}
