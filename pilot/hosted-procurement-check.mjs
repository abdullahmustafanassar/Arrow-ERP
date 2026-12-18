import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {writeCommand} from './write-workflow.mjs';

const host='arrow-erp-staging-celestial-gemini-tptxf5.aws-eu-central-1.turso.io';
const branch='ops/erp-staging-procurement-check';
const emptyQuery="SELECT count(*) AS n FROM sqlite_schema WHERE name IN ('pilot_purchase_orders','pilot_memberships','pilot_receipts','pilot_synthetic_store','pilot_write_audit','pilot_audit_no_update','pilot_audit_no_delete')";
const openDefault=async config=>(await import('@libsql/client/web')).createClient(config);

export async function verifyHostedProcurement(env,open=openDefault) {
  if (env.VERCEL !== '1' || env.VERCEL_ENV !== 'preview' || env.VERCEL_TARGET_ENV !== 'preview' ||
      env.VERCEL_GIT_COMMIT_REF !== branch) return 'skipped';
  const token=env.ERP_ONEOFF_PROCUREMENT_TOKEN;
  if (!token) return 'skipped';
  if (typeof token!=='string' || !token.trim() || token===env.TURSO_AUTH_TOKEN ||
      token===env.ARROW_PILOT_DATABASE_TOKEN) throw Error('ERP staging procurement check rejected its configuration.');
  const deadline=AbortSignal.timeout(30_000);
  const config={url:'https://'+host,authToken:token,
    fetch:(input,init)=>fetch(input,{...init,redirect:'error',signal:AbortSignal.any([deadline,AbortSignal.timeout(5_000),...(init?.signal?[init.signal]:[])])})};
  let client,observer;
  try {
    client=await open(config);
    const tx=await client.transaction('write');
    try {
      const get=async(sql,...args)=>(await tx.execute({sql,args})).rows[0];
      const run=async(sql,...args)=>tx.execute({sql,args});
      assert.equal((await get(emptyQuery)).n,0);
      for (const name of ['0001_foundation','0002_local_write_pilot']) {
        await tx.executeMultiple(await readFile(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8'));
      }
      await run("INSERT INTO pilot_memberships VALUES ('TEST-A','BUYER','buyer',1),('TEST-A','APPROVER','approver',1),('TEST-A','RECEIVER','receiver',1),('TEST-A','VIEWER','viewer',1),('TEST-B','APPROVER','approver',1)");
      const common={id:'ORDER-1',value:1250};
      const draft={...common,action:'draft',requestId:'R-1',vendorRef:'VENDOR-1'};
      const approve={id:common.id,action:'approve',requestId:'R-2'};
      const receive={...common,action:'receive',requestId:'R-3'};
      const write=(subject,organization,command)=>writeCommand({get,run},{subject,organization},command);
      await assert.rejects(write('VIEWER','TEST-A',draft),{code:'FORBIDDEN'});
      assert.deepEqual(await write('BUYER','TEST-A',draft),{id:'ORDER-1',state:'draft'});
      await assert.rejects(write('BUYER','TEST-A',draft),{code:'ORDER_EXISTS'});
      await assert.rejects(write('RECEIVER','TEST-A',receive),{code:'ORDER_STATE'});
      await assert.rejects(write('APPROVER','TEST-B',approve),{code:'ORDER_NOT_FOUND'});
      await run("UPDATE pilot_memberships SET role='approver' WHERE organization_id='TEST-A' AND subject='BUYER'");
      await assert.rejects(write('BUYER','TEST-A',approve),{code:'REQUIRES_INDEPENDENT_APPROVAL'});
      assert.deepEqual(await write('APPROVER','TEST-A',approve),{id:'ORDER-1',state:'approved'});
      await assert.rejects(write('RECEIVER','TEST-A',{...receive,value:1000}),{code:'AMOUNT_MISMATCH'});
      assert.deepEqual(await write('RECEIVER','TEST-A',receive),{id:'ORDER-1',state:'received'});
      await assert.rejects(write('RECEIVER','TEST-A',receive),{code:'ORDER_STATE'});
      const order=await get("SELECT currency,state,total_minor FROM pilot_purchase_orders WHERE organization_id='TEST-A' AND order_id='ORDER-1'");
      assert.deepEqual({...order},{currency:'EGP',state:'received',total_minor:1250});
      assert.equal((await get("SELECT amount_minor FROM pilot_receipts WHERE organization_id='TEST-A' AND order_id='ORDER-1'")).amount_minor,1250);
      assert.equal((await get('SELECT count(*) AS n FROM pilot_purchase_orders')).n,1);
      assert.equal((await get('SELECT count(*) AS n FROM pilot_receipts')).n,1);
      assert.equal((await get("SELECT count(*) AS n FROM pilot_write_audit WHERE organization_id='TEST-A' AND record_id='ORDER-1'")).n,3);
      assert.equal((await get('SELECT count(*) AS n FROM pilot_write_audit')).n,3);
    } finally {
      try { await tx.rollback(); } finally { tx.close(); }
    }
    observer=await open(config);
    assert.equal((await observer.execute(emptyQuery)).rows[0].n,0);
    return 'verified';
  } catch {
    throw Error('ERP staging procurement check did not pass.');
  } finally {
    observer?.close();
    client?.close();
  }
}
