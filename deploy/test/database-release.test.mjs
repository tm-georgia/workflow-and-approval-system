import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { signReceipt } from '../sign-database-receipt.mjs';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { baseline, candidate, databasePolicy, operatorReceipt as verifyOperatorReceipt, receiptBinding, readReceipt, withDatabaseApproval } from '../database-release.mjs';
const keys = generateKeyPairSync('ed25519');
const publicKey = keys.publicKey.export({type:'spki',format:'der'}).toString('base64');
const operatorReceipt = (comments,id,expected) => verifyOperatorReceipt(comments,id,expected,publicKey);

// All synthetic commits, refs and the index belong to the temporary repository.
test('only the baseline and reviewed descendant database trees pass the real Git guard', async t => {
  const tmp = mkdtempSync(path.join(os.tmpdir(),'d2-release-test-'));
  t.after(() => rmSync(tmp,{recursive:true,force:true}));
  const objects = execFileSync('git',['rev-parse','--path-format=absolute','--git-path','objects'],{encoding:'utf8'}).trim();
  execFileSync('git',['init','--bare','--quiet',tmp]);
  const env = {...process.env,GIT_DIR:tmp,GIT_INDEX_FILE:path.join(tmp,'fixture.index'),GIT_ALTERNATE_OBJECT_DIRECTORIES:objects,
    GIT_AUTHOR_NAME:'Fixture',GIT_AUTHOR_EMAIL:'fixture@example.test',GIT_COMMITTER_NAME:'Fixture',GIT_COMMITTER_EMAIL:'fixture@example.test'};
  const git = (args,input) => execFileSync('git',args,{env,input,encoding:'utf8'}).trim();
  const policy = () => databasePolicy((_,args) => git(args));
  const mutate = (parent, tree, file) => {
    git(['read-tree',tree]);
    if (file) git(['update-index','--add','--cacheinfo','100644',git(['hash-object','-w','--stdin'],'different\n'),file]);
    const commit = git(['commit-tree',git(['write-tree']),'-p',parent,'-m','Synthetic fixture']);
    git(['update-ref','HEAD',commit]);
  };
  mutate(baseline,baseline);
  assert.equal(policy(),'baseline');
  mutate(candidate,candidate);
  assert.equal(policy(),'deliverable-2');
  for (const file of [
    'server/prisma/schema.prisma','server/prisma/migrations/20261107063128_init/migration.sql',
    'server/prisma/migrations/20261128000000_review_event/migration.sql','server/prisma/migrations/20261128010000_return_resubmission/migration.sql',
    'server/prisma/migrations/20261128020000_approval_reason/migration.sql','server/prisma/migrations/extra/migration.sql',
    'server/prisma/grants/resubmit.sql','server/prisma/grants/review-event.sql','server/prisma/grants/extra.sql',
  ]) {
    mutate(candidate,candidate,file);
    assert.throws(policy,/separate reviewed migration plan/,file);
  }
  for (const change of ['delete','rename','mode']) {
    git(['read-tree',candidate]);
    const file = 'server/prisma/grants/resubmit.sql';
    if (change === 'mode') git(['update-index','--cacheinfo','100755',git(['rev-parse',candidate+':'+file]),file]);
    else {
      git(['update-index','--index-info'],'0 '+ '0'.repeat(40)+'\t'+file+'\n');
      if (change === 'rename') git(['update-index','--add','--cacheinfo','100644',
        git(['rev-parse',candidate+':'+file]),'server/prisma/grants/renamed.sql']);
    }
    const commit = git(['commit-tree',git(['write-tree']),'-p',candidate,'-m',change]);
    git(['update-ref','HEAD',commit]);
    assert.throws(policy,/separate reviewed migration plan/,change);
  }
  mutate(baseline,candidate);
  assert.throws(policy);
  mutate(candidate,baseline);
  assert.throws(policy,/downgrade/);
});

const context = {sha:candidate,tag:candidate+'-123-1'};
const images = {operations:'example/operations@sha256:'+'a'.repeat(64)};
const binding = receiptBinding(context,images,'example/operations@sha256:'+'b'.repeat(64));
const evidence = {binding,status:'passed',checks:['backup-ready','five-checksums','catalog','event-grants','resubmit-grants','runtime-readback'],
  executions:{migration:'workflow-migrate-abcde',eventGrant:'workflow-migrate-bcdef',resubmitGrant:'workflow-migrate-cdefg',
    history:'workflow-migrate-defgh',runtime:'workflow-readback-efghi'}};
function comment(record=evidence, privateKey=keys.privateKey) {
  const bytes = Buffer.from(JSON.stringify(record));
  const envelope = {payload:bytes.toString('base64'), signature:sign(null,bytes,privateKey).toString('base64')};
  return {commit_id:candidate,id:1234,user:{type:'User',id:42},body:'D2 migration evidence\n'+JSON.stringify(envelope)};
}

test('the operator signing helper produces a verifiable receipt without exposing its key', () => {
  const keyPem = keys.privateKey.export({type:'pkcs8',format:'pem'});
  const body = signReceipt(JSON.stringify(evidence),keyPem);
  assert.ok(!body.includes('PRIVATE KEY'));
  assert.equal(operatorReceipt([{...comment(),body}],'42',binding).commentId,1234);
  const envelope = JSON.parse(body.split('\n')[1]);
  envelope.payload = Buffer.from(JSON.stringify({...evidence,status:'failed'})).toString('base64');
  assert.throws(()=>operatorReceipt([{...comment(),body:'D2 migration evidence\n'+JSON.stringify(envelope)}],'42',binding),/signature/);
});

test('operator evidence must match the run attempt, exact target, images and successful checks', () => {
  assert.equal(operatorReceipt([comment()],'42',binding).commentId,1234);
  assert.equal(operatorReceipt([],'42',binding),undefined);
  assert.throws(()=>operatorReceipt([comment(evidence,generateKeyPairSync('ed25519').privateKey)],'42',binding),/signature/);
  assert.equal(operatorReceipt([comment()],'12',binding),undefined);
  assert.equal(operatorReceipt([comment({...evidence,binding:{...binding,release:candidate+'-123-2'}})],'42',binding),undefined);
  for(const key of ['target','migrationTree','grantsTree','schemaBlob','operations','platformImage']) {
    assert.throws(()=>operatorReceipt([comment({...evidence,binding:{...binding,[key]:'different'}})],'42',binding));
  }
  for(const overrides of [{status:'failed'},{checks:[]},{executions:{}}]) {
    assert.throws(()=>operatorReceipt([comment({...evidence,...overrides})],'42',binding));
  }
  assert.throws(()=>operatorReceipt([comment(),comment()],'42',binding));
});

test('only a verified receipt opens the rollout callback on the migration path',async()=>{
  const steps = [];
  const rollout = () => steps.push('backend','frontend');
  for(const comments of [[],[comment({...evidence,status:'failed'})],
    [comment({...evidence,binding:{...binding,target:'wrong'}})], [comment({...evidence,binding:{...binding,release:'previous'}})]]) {
    await assert.rejects(withDatabaseApproval('deliverable-2',()=>operatorReceipt(comments,'42',binding),rollout));
  }
  assert.deepEqual(steps,[]);
  await withDatabaseApproval('deliverable-2',()=>operatorReceipt([comment()],'42',binding),rollout);
  assert.deepEqual(steps,['backend','frontend']);
});

test('GitHub receipt lookup verifies the signer and paginates past unrelated comments',async()=>{
  const env={D2_OPERATOR_ID:'42',D2_OPERATOR_PUBLIC_KEY:publicKey,GH_TOKEN:'fixture'};
  const seen=[];
  const result=await readReceipt(context,images,binding.platformImage,env,async(url,options)=>{
    seen.push(url);
    assert.equal(options.headers.Authorization,'Bearer fixture');
    return {ok:true,json:async()=>seen.length===1 ? Array.from({length:100},()=>({
      commit_id:candidate,user:{id:12,type:'User'},body:'unrelated'})) : [comment()]};
  });
  assert.equal(result.commentId,1234);
  assert.match(seen[1],/page=2$/);
});

test('receipt lookup rejects API failure and a comment on a different commit',async()=>{
  const env={D2_OPERATOR_ID:'42'};
  await assert.rejects(readReceipt(context,images,binding.platformImage,env,async()=>({ok:false})));
  await assert.rejects(readReceipt(context,images,binding.platformImage,env,async()=>({ok:true,json:async()=>[{...comment(),commit_id:baseline}]})));
});
