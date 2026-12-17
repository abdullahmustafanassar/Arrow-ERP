CREATE TABLE IF NOT EXISTS pilot_purchase_orders (
  organization_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  vendor_ref TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency = 'EGP'),
  total_minor INTEGER NOT NULL CHECK (typeof(total_minor)='integer' AND total_minor BETWEEN 1 AND 100000000),
  state TEXT NOT NULL CHECK (state IN ('draft','approved','received','billed','settled','reconciled')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (organization_id, order_id)
) WITHOUT ROWID;
