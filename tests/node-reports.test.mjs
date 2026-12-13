import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {generateKeyPairSync, sign} from 'node:crypto';
import {onRequestPost, onRequestGet} from '../functions/api/node-reports.js';
import {readReports} from '../src/active-nodes.js';

test('enrolled nodes publish signed updates and names come from enrollment', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../ops/node-reports/schema.sql',import.meta.url),'utf8'));
  const env = {NODE_REPORTS:{prepare(sql) {
    const statement = db.prepare(sql);
    return {bind(...parameters) {return {
      first:()=>statement.get(...parameters), all:()=>({results:statement.all(...parameters)}),
      run:()=>({meta:statement.run(...parameters)})};}};
  }}};
  const {privateKey,publicKey} = generateKeyPairSync('ed25519');
  const key = Buffer.from(publicKey.export({format:'jwk'}).x,'base64url').toString('base64');
  const id = 'ac'.repeat(32), now = Math.floor(Date.now()/1000);
  db.prepare('INSERT INTO node_reporters(node_id, reporting_key, permanent_name) VALUES(?,?,?)')
    .run(id,key,'Silver Falcon');
  const report = {version:1,id,mode:'public',release:'release-21',observed_at:now,installed_updates:[]};
  const signature = sign(null, Buffer.from('NULLADIT:node-report:v1:'+JSON.stringify(report)), privateKey).toString('base64');
  const post = (body, sig = signature)=>onRequestPost({env,request:new Request('https://example.test/api/node-reports',
    {method:'POST',body:JSON.stringify(body),headers:{'X-Node-Signature':sig}})});
  assert.equal((await post(report)).status,200);
  assert.equal((await post(report)).status,409);
  assert.equal((await post({...report,release:'tampered'})).status,403);
  assert.equal((await post({...report,id:'ef'.repeat(32)})).status,403);
  assert.equal((await post({...report,name:'Another user'})).status,400);
  assert.equal((await post({...report,observed_at:now-90})).status,400);
  // GET never reads the visitor's request, including IP headers.
  const view = await (await onRequestGet({env,get request(){throw Error('read visitor metadata');}})).json();
  assert.equal(readReports(view,now*1000).nodes[0].name,'Silver Falcon');
  assert.equal(readReports(view,(now+90)*1000).nodes.length,0);
  const revision = 'fd'.repeat(20);
  const staging = {...report,aurora_staging_release:revision,aurora_receipt_key:true,
    aurora_staging_profile:'nulladit-signal-hybrid-v3-kyber1024-spqr-mlkem768'};
  const stagingSig = sign(null, Buffer.from('NULLADIT:node-report:v1:'+JSON.stringify(staging)), privateKey).toString('base64');
  assert.equal((await post(staging,stagingSig)).status,403);
  assert.equal((await post({...report,aurora_staging_profile:staging.aurora_staging_profile})).status,400);
  assert.equal((await post({...report,aurora_receipt_key:true})).status,400);
  assert.equal((await post({...report,security_profile:'unrecognized'})).status,400);
  db.prepare("UPDATE node_reporters SET site = 'sfo3', observed_at = 0").run();
  assert.equal((await post({...staging,aurora_staging_release:'unknown'},stagingSig)).status,400);
  assert.equal((await post(staging,stagingSig)).status,200);
  const gateway = await (await onRequestGet({env})).json();
  assert.equal(readReports(gateway,now*1000).sfo3.aurora_staging_release,revision);
  assert.equal(readReports(gateway,(now+91)*1000).sfo3.release,'release-21');
  db.exec('DELETE FROM node_reporters');
  assert.equal((await post(report)).status,403);
  assert.equal((await onRequestGet({env:{}})).status,503);
  db.close();
});
