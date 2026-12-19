import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {procurementHandler} from './procurement-http.mjs';
import {openLocalPilot} from './local-write.mjs';

const origin='https://erp.example.test';
const endpoint=origin+'/procurement';
const draft={action:'draft',id:'ORDER-1',requestId:'REQ-1',value:100,vendorRef:'VENDOR-1'};
const approve={action:'approve',id:'ORDER-1',requestId:'REQ-2'};
const receive={action:'receive',id:'ORDER-1',requestId:'REQ-3',value:100};
const req=({session='',body=draft,host=endpoint,from=origin,method='POST',contentType='application/json',headers={}}={})=>
  new Request(host,{method,body:method==='POST'?(typeof body==='string'?body:JSON.stringify(body)):undefined,
    headers:{...(from?{origin:from}:{}),'content-type':contentType,cookie:'session='+session,...headers}});
const config={origin,resolveVerifiedSession:async()=>null,write:async()=>assert.fail('Unexpected write')};

test('rejects missing session despite client identity headers',async()=>{
  const response=await procurementHandler(config)(req({headers:{'x-organization':'ORG-A','x-user':'BUYER'}}));
  assert.equal(response.status,401);
  assert.equal(response.headers.get('cache-control'),'no-store');
});
test('rejects methods, origins and content types before session resolution',async()=>{
  const handler=procurementHandler({...config,resolveVerifiedSession:async()=>assert.fail('Unexpected session check')});
  const get=await handler(req({method:'GET'}));
  assert.equal(get.status,405);
  assert.equal(get.headers.get('allow'),'POST');
  assert.equal((await handler(req({from:null}))).status,403);
  assert.equal((await handler(req({from:'https://another.example.test'}))).status,403);
  assert.equal((await handler(req({host:'https://another.example.test/procurement'}))).status,403);
  assert.equal((await handler(req({contentType:'text/plain'}))).status,415);
});
test('rejects malformed, oversized and augmented commands before persistence',async()=>{
  const handler=procurementHandler({...config,resolveVerifiedSession:async()=>({organization:'ORG-A',subject:'BUYER'})});
  for(const body of ['{', ' '.repeat(4097)+JSON.stringify(draft), {...draft,organization:'ORG-B'}, {...draft,role:'approver'}, [], {...draft,action:'constructor'}]){
    const response=await handler(req({body}));
    assert.equal(response.status,400);
  }
});
test('bound session drives synthetic order through approval and receipt without cross-organization access',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'erp-http-'));
  const file=join(dir,'pilot.sqlite');
  const app=openLocalPilot(file);
  const db=new DatabaseSync(file);
  t.after(()=>{app.close();db.close();rmSync(dir,{force:true,recursive:true});});
  db.exec("INSERT INTO pilot_memberships VALUES('ORG-A','BUYER','buyer',1),('ORG-A','APPROVER','approver',1),('ORG-B','APPROVER','approver',1),('ORG-A','RECEIVER','receiver',1)");
  const sessions={'session=BUY':{organization:'ORG-A',subject:'BUYER'},'session=APP':{organization:'ORG-A',subject:'APPROVER'},'session=OTHER':{organization:'ORG-B',subject:'APPROVER'},'session=REC':{organization:'ORG-A',subject:'RECEIVER'}};
  const handler=procurementHandler({origin,resolveVerifiedSession:async request=>sessions[request.headers.get('cookie')],write:app.write});
  const send=(session,body,headers)=>handler(req({session,body,headers}));
  assert.equal((await send('BUY',draft)).status,200);
  assert.equal((await send('OTHER',approve,{'x-organization':'ORG-A'})).status,404);
  assert.equal((await send('BUY',approve)).status,403);
  assert.equal((await send('REC',receive)).status,409);
  assert.equal((await send('APP',approve)).status,200);
  assert.equal((await send('REC',{...receive,value:99})).status,409);
  assert.deepEqual(await (await send('REC',receive)).json(),{id:'ORDER-1',state:'received'});
  assert.equal((await send('REC',receive)).status,409);
  assert.equal(db.prepare('SELECT count(*) AS n FROM pilot_receipts').get().n,1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM pilot_write_audit').get().n,3);
  assert.equal(db.prepare("SELECT count(*) AS n FROM pilot_purchase_orders WHERE organization_id='ORG-B'").get().n,0);
});
test('sanitizes session and write dependency failures',async()=>{
  for(const handler of [
    procurementHandler({...config,resolveVerifiedSession:async()=>{throw Error('private resolver detail');}}),
    procurementHandler({...config,resolveVerifiedSession:async()=>({organization:'ORG-A',subject:'BUYER'}),write:async()=>{throw Error('private database detail');}})
  ]){
    const response=await handler(req());
    assert.equal(response.status,503);
    assert.deepEqual(await response.json(),{error:'PILOT_UNAVAILABLE'});
  }
});
