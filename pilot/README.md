# Local synthetic write fixture

Run `node --test pilot/local-write.test.mjs` using Node 24. The suite creates and removes a temporary SQLite file. It uses fictional data only and has no networking, public route or production schema access. The Vercel build does not copy these files to its public output.

ERP: tenant-scoped buyer drafts a purchase order; a separate approver advances it; a receiver records one matching full receipt. No partial receipts, supplier-payment, stock or Finance posting integration.

Membership checks and action audit are within the same SQLite transaction. Actor and organization are trusted inputs for this server-library fixture, not user-submitted values. No hosted auth adapter is provided. Before a hosted pilot, implement signed-in identity binding, a remote transactional backend with tested concurrent writes, privacy and recovery controls, and a protected preview. Do not apply this migration in production or use real records.
