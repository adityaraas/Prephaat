import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile,writeFile,unlink } from 'node:fs/promises';
import { sql } from '../db.ts';
import { createSession } from '../auth.ts';
const base='http://localhost:3000',file='tmp/planner-fixtures.json';
type Fixture={id:number;email:string;cookie:string};
const fixtures:Fixture[]=[];
async function cleanup(rows:Fixture[]) {
  for(const row of rows)await sql`DELETE FROM accounts WHERE id=${row.id} AND email=${row.email} AND name='Planner integration test'`;
  await unlink(file).catch(()=>{});
}
if(process.argv.includes('--cleanup')) {
  await cleanup(JSON.parse(await readFile(file,'utf8')));await sql.end();console.log('Temporary planner test accounts and sessions removed.');process.exit(0);
}
let success=false;
try {
  for(let i=0;i<2;i++) {
    const email=`planner-test-${randomUUID()}@example.invalid`;
    const [row]=await sql<{id:number}[]>`INSERT INTO accounts(name,email,role) VALUES ('Planner integration test',${email},'student') RETURNING id`;
    fixtures.push({id:row.id,email,cookie:'session='+await createSession(row.id)});
  }
  const [a,b]=fixtures;
  async function get(path:string,user:Fixture|null=a) {
    const r=await fetch(base+path,{headers:user?{cookie:user.cookie}:{}});return {status:r.status,body:await r.json()};
  }
  async function mutate(method:string,path:string,data:unknown,user:Fixture|null=a,id=randomUUID(),expected=200) {
    const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(user?{cookie:user.cookie}:{})},body:JSON.stringify({operationId:id,data})});
    const body=await r.json();assert.equal(r.status,expected,method+' '+path+': '+JSON.stringify(body));return {body,id};
  }
  for(const path of ['/api/planner','/api/planner/blocks','/api/planner/blocks/private'])assert.equal((await get(path,null)).status,401);
  await mutate('POST','/api/planner/blocks',{},null,randomUUID(),401);
  await mutate('PATCH','/api/planner/settings',{exam:'2027-06-01',hours:4});
  assert.equal((await get('/api/planner')).body.hours,4);
  const block={id:'api-block',date:'2026-11-02',time:'09:00',minutes:60,type:'study',subject:'polity',title:'Constitution',materialId:'lesson:polity:1',task:null,done:false};
  const created=await mutate('POST','/api/planner/blocks',block);
  assert.equal((await get('/api/planner/blocks')).body.blocks.length,1);
  assert.equal((await get('/api/planner/blocks/api-block',b)).status,404);
  await mutate('PATCH','/api/planner/blocks/api-block',{title:'Updated'},b,randomUUID(),404);
  await mutate('DELETE','/api/planner/blocks/api-block',{},b);
  assert.equal((await get('/api/planner/blocks/api-block')).body.block.title,'Constitution');
  await mutate('POST','/api/planner/blocks',{...block,title:'Other account'},b);
  assert.equal((await get('/api/planner/blocks/api-block',b)).body.block.title,'Other account');
  await mutate('PATCH','/api/planner/blocks/api-block',{title:'Rights'});
  const done=await mutate('PUT','/api/planner/blocks/api-block/complete',{done:true});
  assert.equal((await get('/api/planner/blocks/api-block')).body.block.done,true);
  assert.equal((await mutate('PUT','/api/planner/blocks/api-block/complete',{done:true},a,done.id)).body.replayed,true);
  await mutate('PUT','/api/planner/blocks/api-block/complete',{done:false},a,done.id,409);
  await mutate('DELETE','/api/planner/blocks/api-block',{});
  await mutate('POST','/api/planner/blocks',block,a,created.id);
  assert.equal((await get('/api/planner/blocks/api-block')).status,404,'Replayed creation must not resurrect a deleted block');
  const linked={...block,id:'linked',task:2};await mutate('POST','/api/planner/blocks',linked);
  await mutate('PUT','/api/planner/checklist',{date:block.date,task:2,done:true});
  assert.equal((await get('/api/planner/blocks/linked')).body.block.done,true);
  await mutate('PATCH','/api/planner/blocks/linked',{date:'2026-11-03'});
  assert.equal((await get('/api/planner/blocks/linked')).body.block.done,false);
  await mutate('PUT','/api/planner/blocks/linked/complete',{done:true});
  assert.deepEqual((await get('/api/planner')).body.checks['2026-11-03'],[2]);
  await mutate('PUT','/api/planner/blocks/linked/complete',{done:false});
  const clientId=randomUUID(),migration={clientId,hasSettings:true,plan:{exam:'2028-01-01',hours:8,blocks:[block,{...block,id:'imported'}]},checks:{'2026-11-03':[2],'2026-11-04':[0,1]}};
  await mutate('POST','/api/planner/migrate',migration);
  let snapshot=(await get('/api/planner')).body;
  assert.equal(snapshot.exam,'2027-06-01','An old browser must not overwrite current server settings');
  assert.deepEqual(snapshot.checks['2026-11-03'],[],'An old browser must not re-check a task cleared on the server');
  assert.equal(snapshot.blocks.some((x:any)=>x.id==='api-block'),false,'Import must not resurrect deleted IDs');
  await mutate('PATCH','/api/planner/blocks/imported',{title:'Changed after import'});
  await mutate('POST','/api/planner/migrate',migration);
  assert.equal((await get('/api/planner/blocks/imported')).body.block.title,'Changed after import');
  await mutate('POST','/api/planner/migrate',{clientId:randomUUID(),hasSettings:false,plan:{blocks:[{...block,id:'invalid',time:'25:00'}]},checks:{'2026-11-05':[0]}},a,randomUUID(),400);
  assert.equal((await get('/api/planner')).body.checks['2026-11-05'],undefined,'Failed import must roll back checklist rows');
  await mutate('POST','/api/planner/blocks',{...block,id:'bad',date:'2026-02-31'},a,randomUUID(),400);
  await mutate('PATCH','/api/planner/settings',{hours:24},a,randomUUID(),400);
  const wrongAccount=await fetch(base+'/api/planner',{headers:{cookie:a.cookie,'X-Planner-Account':String(b.id)}});assert.equal(wrongAccount.status,403);await wrongAccount.arrayBuffer();
  for(const user of fixtures) {
    await sql`DELETE FROM planner_blocks WHERE account_id=${user.id}`;
    await sql`DELETE FROM planner_settings WHERE account_id=${user.id}`;
    await sql`DELETE FROM planner_checklist_tasks WHERE account_id=${user.id}`;
    await sql`DELETE FROM planner_migrations WHERE account_id=${user.id}`;
    await sql`DELETE FROM planner_operations WHERE account_id=${user.id}`;
  }
  await writeFile(file,JSON.stringify(fixtures));success=true;
  console.log('PASS: authenticated CRUD, per-user isolation, completion/checklist linkage, retry idempotency, deleted-block safety, atomic one-time migration, input validation and account-switch protection.');
} finally {if(!success)await cleanup(fixtures);await sql.end();}
