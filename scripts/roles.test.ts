import test from 'node:test';
import assert from 'node:assert/strict';
import { accountRole, isStaff, staffOnlyRoute } from '../roles.ts';

test('roles default to student and only faculty/admin have staff access', () => {
  for (const value of [undefined,null,'','student','administrator','ADMIN',{},1]) {
    assert.equal(accountRole(value),'student'); assert.equal(isStaff(value),false);
  }
  for (const role of ['faculty','admin']) { assert.equal(accountRole(role),role);assert.equal(isStaff(role),true); }
});
test('page aliases and static filenames are protected, including normalized paths', () => {
  for (const path of ['/faculty','/faculty.html','/records','/records.html','/FACULTY.HTML','/records.html.','/x/../faculty.html','//records.html','/faculty/']) {
    assert.equal(staffOnlyRoute('GET',path,new URLSearchParams()),true,path);
  }
});
test('all private faculty and records operations require staff', () => {
  for (const [method,path,query] of [['GET','/api/users',''],['POST','/api/users',''],['POST','/api/faculty/claim',''],['GET','/api/materials','mine=1'],['POST','/api/materials',''],['DELETE','/api/materials/123','']] as const) {
    assert.equal(staffOnlyRoute(method,path,new URLSearchParams(query)),true,method+' '+path);
  }
});
test('common authentication and published student study content stay accessible', () => {
  for (const path of ['/api/me','/api/login','/api/signup','/api/logout','/api/materials','/home','/performance.html']) assert.equal(staffOnlyRoute('GET',path,new URLSearchParams()),false,path);
});
