import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const ref = v => typeof v === 'string' && /^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(v);
const amount = v => Number.isSafeInteger(v) && v >= 1 && v <= 100_000_000;
function fail(code) { throw Object.assign(new Error(code), {code}); }

export function openLocalPilot(filename) {
  if (!filename || !filename.endsWith('.sqlite')) throw new TypeError('Use a dedicated local .sqlite file.');
  const db = new DatabaseSync(filename,{enableForeignKeyConstraints:true,timeout:1000});
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const name of ['0001_foundation','0002_local_write_pilot']) {
      db.exec(readFileSync(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8'));
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); db.close(); throw error; }
  const get = (s,...args) => db.prepare(s).get(...args);
  const run = (s,...args) => db.prepare(s).run(...args);
  function write(identity, command) {
    // The caller must supply a trusted server identity. No HTTP endpoint or login is provided.
    if (!identity || !ref(identity.subject) || !ref(identity.organization)) fail('FORBIDDEN');
    if (!command || !ref(command.requestId) || !ref(command.id)) fail('INVALID_COMMAND');
    const org = identity.organization, actor = identity.subject;
    db.exec('BEGIN IMMEDIATE');
    try {
      const role = get('SELECT role FROM pilot_memberships WHERE organization_id=? AND subject=? AND active=1',org,actor)?.role;
      const result = action({role,org,actor,get,run}, command);
      if (get('SELECT 1 FROM pilot_write_audit WHERE organization_id=? AND request_id=?',org,command.requestId)) fail('DUPLICATE_REQUEST');
      run('INSERT INTO pilot_write_audit(organization_id,request_id,actor,action,record_id) VALUES(?,?,?,?,?)',org,command.requestId,actor,command.action,command.id);
      db.exec('COMMIT');
      return result;
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  return { write, close: () => db.close() };
}

function action({role,org,actor,get,run},command) {
  const {action,id,value,vendorRef} = command;
  const roles = {draft:'buyer',approve:'approver',receive:'receiver'};
  if (!Object.hasOwn(roles,action)) fail('INVALID_COMMAND');
  if (roles[action] !== role) fail('FORBIDDEN');
  const existing = get('SELECT state,total_minor FROM pilot_purchase_orders WHERE organization_id=? AND order_id=?',org,id);
  if (action === 'draft') {
    if (!ref(vendorRef) || !amount(value)) fail('INVALID_COMMAND');
    if (existing) fail('ORDER_EXISTS');
    run("INSERT INTO pilot_purchase_orders (organization_id,order_id,vendor_ref,currency,total_minor,state) VALUES (?,?,?,'EGP',?,'draft')",org,id,vendorRef,value);
    return {id,state:'draft'};
  }
  if (!existing) fail('ORDER_NOT_FOUND');
  if (action === 'approve') {
    if (existing.state !== 'draft') fail('ORDER_STATE');
    const author = get("SELECT actor FROM pilot_write_audit WHERE organization_id=? AND action='draft' AND record_id=?",org,id)?.actor;
    if (!author || author === actor) fail('REQUIRES_INDEPENDENT_APPROVAL');
    run("UPDATE pilot_purchase_orders SET state='approved' WHERE organization_id=? AND order_id=?",org,id);
    return {id,state:'approved'};
  }
  if (existing.state !== 'approved') fail('ORDER_STATE');
  if (!amount(value) || value !== existing.total_minor) fail('AMOUNT_MISMATCH');
  run('INSERT INTO pilot_receipts(organization_id, order_id, amount_minor) VALUES (?,?,?)',org,id,value);
  run("UPDATE pilot_purchase_orders SET state='received' WHERE organization_id=? AND order_id=?",org,id);
  return {id,state:'received'};
}
