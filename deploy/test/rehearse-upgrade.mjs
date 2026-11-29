// Local-only PostgreSQL 17 upgrade. The database has no network interface beyond loopback.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const exec = (args, input) => execFileSync('docker', args, {input, encoding:'utf8', windowsHide:true}).trim();
const context = exec(['context','show']);
const endpoint = JSON.parse(exec(['context','inspect',context]))[0].Endpoints.docker.Host;
assert.match(endpoint, /^(unix:\/\/\/|npipe:\/\/\/\/\.\/pipe\/)/, 'Select a local Docker engine');
const docker = (args,input) => exec(['--context',context,...args],input);
const name = 'd2-rehearsal-' + randomUUID();
const ops = docker(['image','inspect','workflow-operations:d2-rehearsal','--format','{{.Id}}']);
const backend = docker(['image','inspect','workflow-backend:d2-rehearsal','--format','{{.Id}}']);
const url = role => 'postgresql://' + role + '@127.0.0.1:5432/workflow';
const owned = [];
try {
  const database = docker(['run','--rm','-d','--network','none','--name',name,
    '--tmpfs','/var/lib/postgresql/data','-e','POSTGRES_DB=workflow','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17-alpine']);
  owned.push(database);
  const net = ['--network','container:' + database];
  const operation = (role,args,input) => docker(['run','--rm','-i',...net,'-e','DATABASE_URL='+url(role),ops,...args],input);
  const sql = (role,query) => docker(['exec','-i',database,'psql','-XAtq','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-U',role,'-d','workflow'],query);
  let ready = false;
  for (let i=0; i<60 && !ready; i++) {
    try { docker(['exec',database,'pg_isready','-h','127.0.0.1','-U','postgres','-d','workflow']); ready=true; }
    catch { await delay(500); }
  }
  assert.ok(ready);
  console.log('PostgreSQL',sql('postgres','SHOW server_version;'),'operations',ops,'backend',backend);
  sql('postgres','CREATE ROLE workflow_migrator LOGIN; CREATE ROLE workflow_runtime LOGIN; ALTER SCHEMA public OWNER TO workflow_migrator;');
  const migrator = 'workflow_migrator', runtime = 'workflow_runtime';
  operation(migrator,['node','--input-type=module','-'],`
    import fs from 'node:fs'; import {execFileSync} from 'node:child_process';
    const root=fs.mkdtempSync('/tmp/sprint1-');
    for (const name of ['migration_lock.toml','20261107063128_init','20261112000000_reviewer_assignment'])
      fs.cpSync('prisma/migrations/'+name,root+'/'+name,{recursive:true});
    const config=root+'/baseline.mjs';
    fs.writeFileSync(config,'export default '+JSON.stringify({schema:'/app/prisma/schema.prisma',migrations:{path:root},datasource:{url:process.env.DATABASE_URL}}));
    execFileSync('node',['node_modules/prisma/build/index.js','migrate','deploy','--config',config],{stdio:'inherit'});
  `);
  assert.equal(sql(migrator,'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL;'),'2');
  const hash = operation(migrator,['node','-e',"console.log(require('bcryptjs').hashSync('rehearsal-only',10))"]);
  assert.match(hash,/^\$2[aby]\$10\$[./A-Za-z0-9]{53}$/);
  sql(migrator,`GRANT USAGE ON SCHEMA public TO workflow_runtime;
    GRANT SELECT, INSERT ON "User","Request" TO workflow_runtime;
    GRANT UPDATE (status,"reviewerId","decidedAt") ON "Request" TO workflow_runtime;
    GRANT USAGE ON SEQUENCE "User_id_seq","Request_id_seq" TO workflow_runtime;
    INSERT INTO "User"(email,"passwordHash",role) VALUES ('owner@example.test','${hash}','REQUESTER'),
    ('reviewer@example.test','${hash}','REVIEWER'), ('other@example.test','${hash}','REQUESTER');
    INSERT INTO "Request"(title,description,"requesterId","assignedReviewerId","reviewerId",status,"decidedAt") VALUES
    ('Legacy decision','Approved before upgrade',1,2,2,'APPROVED',now()), ('Pending purchase','Created before upgrade',1,2,NULL,'PENDING',NULL);`);
  const snapshot = 'SELECT row_to_json(r) FROM "Request" r WHERE id IN (1,2) ORDER BY id;';
  const before = sql(runtime,snapshot);
  function upgrade() {
    console.log(operation(migrator,['node','scripts/verify-release-db.mjs','preflight']));
    console.log(operation(migrator,['npm','run','migrate','--','--config','prisma7.config.ts']));
    for (const file of ['review-event','resubmit']) {
      operation(migrator,['node','node_modules/prisma/build/index.js','db','execute','--config','prisma7.config.ts','--file','prisma/grants/'+file+'.sql']);
    }
    console.log(operation(migrator,['node','scripts/verify-release-db.mjs','history']));
    console.log(operation(runtime,['node','scripts/verify-release-db.mjs','runtime']));
  }
  upgrade();
  assert.equal(sql(runtime,snapshot),before);
  assert.equal(sql(runtime,'SELECT count(*) FROM "ReviewEvent";'),'0');
  const startBackend = (image,port) => docker(['run','--rm','-d',...net,'-e','DATABASE_URL='+url(runtime),'-e','PORT='+port,'-e','HOST=127.0.0.1',
    '-e','DESIGNATED_REVIEWER_EMAIL=reviewer@example.test','-e','JWT_SECRET='+randomUUID()+randomUUID(),image]);
  const oldApi = startBackend('workflow-backend:d2-sprint1',3001);
  owned.push(oldApi);
  operation(runtime,['node','--input-type=module','-'],`
    import assert from 'node:assert/strict';
    const base='http://127.0.0.1:3001/api';
    for(let i=0;i<60;i++){try{if((await fetch(base+'/health')).ok) break;}catch{} await new Promise(r=>setTimeout(r,250));}
    const login=await fetch(base+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email:'owner@example.test',password:'rehearsal-only'})});
    assert.equal(login.status,200);
    const res=await fetch(base+'/requests/mine',{headers:{Cookie:login.headers.get('set-cookie').split(';')[0]}});
    assert.equal(res.status,200);assert.deepEqual((await res.json()).map(r=>r.status).sort(),['APPROVED','PENDING']);
  `);
  console.log('PASS Sprint 1 backend reads both pre-upgrade statuses on upgraded database before workflow writes.');
  docker(['stop',oldApi]);
  owned.pop();
  owned.push(startBackend(backend,3000));
  console.log(operation(runtime,['node','--input-type=module','-'],`
    import assert from 'node:assert/strict';
    const base='http://127.0.0.1:3000/api';
    for(let i=0;i<60;i++){try{if((await fetch(base+'/health')).ok) break;}catch{} await new Promise(r=>setTimeout(r,250));}
    async function login(email){const res=await fetch(base+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email,password:'rehearsal-only'})}); assert.equal(res.status,200); return res.headers.get('set-cookie').split(';')[0];}
    const owner=await login('owner@example.test'), reviewer=await login('reviewer@example.test'), other=await login('other@example.test');
    async function call(cookie,path,method='GET',body){const res=await fetch(base+path,{method,headers:{Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(body)});
      assert.ok(res.ok,method+' '+path+' '+res.status);return res.json();}
    const list=await call(owner,'/requests/mine'); const old=list.find(r=>r.id===1); assert.equal(old.status,'APPROVED'); assert.deepEqual(old.history,[]);
    await call(reviewer,'/requests/2/decision','PATCH',{decision:'RETURNED',reason:'Itemize costs'});
    await call(owner,'/requests/2/resubmit','PATCH',{title:'Corrected purchase',description:'Two items'});
    await call(reviewer,'/requests/2/decision','PATCH',{decision:'APPROVED',reason:'Within budget'});
    const next=await call(owner,'/requests','POST',{title:'Other purchase',description:'Rejection fixture'});
    await call(reviewer,'/requests/'+next.id+'/decision','PATCH',{decision:'REJECTED',reason:'Over budget'});
    const approved=await call(owner,'/requests/mine?status=APPROVED');assert.deepEqual(approved.map(r=>r.id).sort(),[1,2]);
    const corrected=approved.find(r=>r.id===2);assert.equal(corrected.title,'Corrected purchase');assert.equal(corrected.description,'Two items');
    assert.deepEqual(corrected.history.map(e=>[e.action,e.reason]),[['RETURNED','Itemize costs'],['RESUBMITTED',null],['APPROVED','Within budget']]);
    assert.deepEqual(await call(other,'/requests/mine?status=APPROVED'),[]);
    console.log('PASS legacy owner read, return/resubmit/approve, reject and two-owner status filter as workflow_runtime');
  `));
  const allRows = 'SELECT row_to_json(r) FROM "Request" r ORDER BY id; SELECT row_to_json(e) FROM "ReviewEvent" e ORDER BY id;';
  const saved = sql(runtime,allRows);
  assert.equal(sql(runtime,'SELECT count(DISTINCT id) FROM "ReviewEvent";'),'4');
  upgrade();
  assert.equal(sql(runtime,allRows),saved);
  console.log('PASS both original rows preserved on upgrade; four distinct generated event IDs; retry preserved all requests and events.');
} finally {
  // Only exact container IDs returned by this invocation are stopped. --rm removes the owned containers.
  for(const id of owned.reverse()) docker(['stop',id]);
}
