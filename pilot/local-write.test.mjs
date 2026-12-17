import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLocalPilot } from './local-write.mjs';

test('authorized local writes, scoped rejection, rollback, and persistent audit',async t=>{
 const folder=mkdtempSync(join(tmpdir(),'arrow-durable-'));
 const file=join(folder,'pilot.sqlite');
 let app = openLocalPilot(file);
 const fixture = new DatabaseSync(file);
 t.after(()=>{app.close(); fixture.close(); rmSync(folder,{recursive:true,force:true});});
 const error=(f,code)=>assert.rejects(f,{code});
 const actor=(subject,organization='ORG-A')=>({subject,organization});

 const cmd=(action,id,requestId,value)=>({action,id,requestId,value,vendorRef:'V-1'});
 fixture.exec("INSERT INTO pilot_memberships VALUES('ORG-A','BUYER','buyer',1),('ORG-A','APPROVER','approver',1),('ORG-A','RECEIVER','receiver',1),('ORG-B','APPROVER','approver',1),('ORG-A','INACTIVE','buyer',0)");
 await error(()=>app.write(actor('INACTIVE'),cmd('draft','O-1','R-1',100)),'FORBIDDEN');
 assert.equal((await app.write(actor('BUYER'),cmd('draft','O-1','R-1',100))).state,'draft');
 await error(()=>app.write(actor('APPROVER','ORG-B'),cmd('approve','O-1','R-2')),'ORDER_NOT_FOUND');
 await error(()=>app.write(actor('RECEIVER'),cmd('receive','O-1','R-2',100)),'ORDER_STATE');
 fixture.exec("UPDATE pilot_memberships SET role='approver' WHERE subject='BUYER'");
 await error(()=>app.write(actor('BUYER'),cmd('approve','O-1','R-2')),'REQUIRES_INDEPENDENT_APPROVAL');
 await error(()=>app.write(actor('APPROVER'),cmd('approve','O-1','R-1')),'DUPLICATE_REQUEST');
 assert.equal(fixture.prepare('SELECT state FROM pilot_purchase_orders').get().state,'draft');
 assert.equal((await app.write(actor('APPROVER'),cmd('approve','O-1','R-2'))).state,'approved');
 await error(()=>app.write(actor('RECEIVER'),cmd('receive','O-1','R-3',99)),'AMOUNT_MISMATCH');
 assert.equal((await app.write(actor('RECEIVER'),cmd('receive','O-1','R-3',100))).state,'received');
 await error(()=>app.write(actor('RECEIVER'),cmd('receive','O-1','R-4',100)),'ORDER_STATE');
 app.close(); app=openLocalPilot(file);
 assert.equal(fixture.prepare('SELECT amount_minor FROM pilot_receipts').get().amount_minor,100);
 assert.equal(fixture.prepare('SELECT state FROM pilot_purchase_orders').get().state,'received');

 assert.equal(fixture.prepare('SELECT count(*) AS n FROM pilot_write_audit').get().n,3);
 assert.throws(()=>fixture.exec('DELETE FROM pilot_write_audit'),/append-only/);
});
