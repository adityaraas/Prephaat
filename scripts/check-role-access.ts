import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { sql } from '../db.ts';
import { hashPassword } from '../auth.ts';

// Explicit integration check against a running local server. Creates isolated
// test accounts and deletes them (including their sessions) in finally.
const base = process.env.ROLE_TEST_BASE_URL || 'http://localhost:3000';
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base)) throw Error('Use a local test server.');
const accountIds: number[] = [];
const password = randomBytes(24).toString('hex');
const suffix = randomBytes(10).toString('hex');
const protectedRoutes: [string,string,number][] = [
  ['GET','/faculty',200],['GET','/faculty.html',200],['GET','/records',200],['GET','/records.html',200],
  ['GET','/api/users',200],['POST','/api/users',400],['POST','/api/faculty/claim',400],
  ['GET','/api/materials?mine=1',200],['POST','/api/materials',400],['DELETE','/api/materials/2147483647',404]
];
async function request(method: string, path: string, cookie = '') {
  return fetch(base+path,{method,redirect:'manual',headers:{'Content-Type':'application/json',...(cookie?{cookie}:{})},...(method==='POST'?{body:'{}'}:{})});
}
try {
  for (const [method,path] of protectedRoutes) { const r = await request(method,path);assert.equal(r.status,401,'anonymous '+method+' '+path);await r.arrayBuffer(); }
  for (const role of ['student','faculty','admin']) {
    const email = `role-test-${suffix}-${role}@example.invalid`;
    const [row] = await sql<{id:number}[]>`INSERT INTO accounts (name,email,password_hash,role) VALUES ('Role access test',${email},${await hashPassword(password)},${role}) RETURNING id`;
    accountIds.push(row.id);
    const login = await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});
    assert.equal(login.status,200);assert.equal((await login.json()).account.role,role);
    const cookie = login.headers.get('set-cookie')!.split(';')[0];
    const me = await request('GET','/api/me',cookie);assert.equal((await me.json()).account.role,role);
    for (const [method,path,allowedStatus] of protectedRoutes) { const r = await request(method,path,cookie);assert.equal(r.status,role==='student'?403:allowedStatus,role+' '+method+' '+path);await r.arrayBuffer(); }
    if (role==='student') {
      for (const path of ['/FACULTY.HTML','/records.html.','/faculty/']) { const r = await request('GET',path,cookie);assert.equal(r.status,403,path);await r.arrayBuffer(); }
      const published = await request('GET','/api/materials',cookie);assert.equal(published.status,200);await published.arrayBuffer();
      const claim = await fetch(base+'/api/faculty/claim',{method:'POST',headers:{'Content-Type':'application/json',cookie},body:JSON.stringify({code:process.env.FACULTY_INVITE||'prephaat-faculty'})});assert.equal(claim.status,403);await claim.arrayBuffer();
    }
    console.log(`PASS: ${role} page/API permissions, login role and session role.`);
  }
  const signup = await fetch(base+'/api/signup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Role default test',email:`role-test-${suffix}-signup@example.invalid`,mobile_no:'0000000000',password,role:'admin'})});
  assert.equal(signup.status,201);const data = await signup.json();accountIds.push(data.account.id);assert.equal(data.account.role,'student');
  console.log('PASS: anonymous access denied; signup cannot assign itself admin; student cannot use the faculty invite to escalate.');
} finally {
  for (const id of accountIds) await sql`DELETE FROM accounts WHERE id = ${id}`;
  await sql.end();
}
