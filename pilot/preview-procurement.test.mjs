import test from 'node:test';
import assert from 'node:assert/strict';
import {previewProcurement,previewBranch,previewPath} from './preview-procurement.mjs';

const origin='https://arrow-erp-isolated.vercel.app';
const env={VERCEL:'1',VERCEL_ENV:'preview',VERCEL_TARGET_ENV:'preview',VERCEL_GIT_COMMIT_REF:previewBranch,ERP_ENABLE_PROCUREMENT_PREVIEW:'1',VERCEL_URL:new URL(origin).hostname};
const req = (url=origin+previewPath,session='') => new Request(url,{method:'POST',headers:{origin,'content-type':'application/json',cookie:session},body:JSON.stringify({action:'draft',id:'ORDER-1',requestId:'REQ-1',value:100,vendorRef:'VENDOR-1'})});
const inaccessible={origin,resolveVerifiedSession:async()=>assert.fail('must not call auth'),write:async()=>assert.fail('must not write')};

test('production, another branch, disabled Preview, and an alias are invisible',async()=>{
  for(const [key,value] of [['VERCEL_ENV','production'],['VERCEL_TARGET_ENV','production'],['VERCEL_GIT_COMMIT_REF','main'],['ERP_ENABLE_PROCUREMENT_PREVIEW','0'],['VERCEL_URL','another.vercel.app']]){
    const r=await previewProcurement({...inaccessible,env:{...env,[key]:value}})(req());
    assert.equal(r.status,404);
    assert.equal(r.headers.get('cache-control'),'no-store');
  }
});
test('exact host and route only; nonmatching requests never reach auth',async()=>{
  const route=previewProcurement({...inaccessible,env});
  for(const url of [origin+'/',origin+previewPath+'?x=y','https://another.vercel.app'+previewPath])
    assert.equal((await route(req(url))).status,404);
});
test('exact staged route uses only explicitly verified session identity',async()=>{
  let writes=0;
  const route=previewProcurement({env,origin,resolveVerifiedSession:async r=>r.headers.get('cookie')==='test=synthetic'?{organization:'ORG-A',subject:'BUYER'}:null,
    write:async(args)=>{writes++; assert.equal(args.organization,'ORG-A');assert.equal(args.subject,'BUYER');return {id:'ORDER-1',state:'draft'};}});
  assert.equal((await route(req())).status,401);
  assert.equal((await route(req(origin+previewPath,'test=synthetic'))).status,200);
  assert.equal(writes,1);
});
