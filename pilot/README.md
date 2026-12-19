# Local synthetic write fixture

Run `node --test pilot/local-write.test.mjs` using Node 24. The suite creates and removes a temporary SQLite file. It uses fictional data only and has no networking, public route or production schema access. The Vercel build does not copy these files to its public output.

ERP: tenant-scoped buyer drafts a purchase order; a separate approver advances it; a receiver records one matching full receipt. No partial receipts, supplier-payment, stock or Finance posting integration.

Membership checks and action audit are within the same SQLite transaction. Actor and organization are trusted inputs for this server-library fixture, not user-submitted values. No hosted auth adapter is provided. Before a hosted pilot, implement signed-in identity binding, a remote transactional backend with tested concurrent writes, privacy and recovery controls, and a protected preview. Do not apply this migration in production or use real records.

## Staging adapter

The SDK-backed adapter is fail-closed and is not called by the public site or by a Vercel build. It requires an explicit Preview-only enable switch, a separate product-specific synthetic hostname, separate credentials, and a product-bound store marker checked in the same write transaction before any workflow statement. Missing markers or configurations fail closed. The caller must still bind subject/organization from verified claims rather than client JSON. No hosted handler, credentials, or database provisioning is included.

Use only the pinned disposable Preview host `arrow-erp-staging-celestial-gemini-tptxf5.aws-eu-central-1.turso.io`, with migration files applied to that isolated store and fictional memberships seeded deliberately. Explicitly create the guard in that database only, with the product value `erp` and marker `synthetic-preview-only`:

```sql
CREATE TABLE pilot_synthetic_store (product TEXT PRIMARY KEY, marker TEXT NOT NULL);
INSERT INTO pilot_synthetic_store VALUES ('erp', 'synthetic-preview-only');
```

Configure only the protected Vercel Preview environment with `ARROW_ENABLE_SYNTHETIC_PILOT=1`, `ARROW_PILOT_DATABASE_URL`, exact `ARROW_PILOT_DATABASE_HOST`, and a dedicated write-scoped `ARROW_PILOT_DATABASE_TOKEN`. Do not reuse the site's read-only production probe credentials. If commit acknowledgement is uncertain, query the record by its uniquely scoped reference before retrying. Do not stage writes until the protected test entry point, synthetic fixtures, credential separation and cleanup are approved, and never use these settings in production.

`procurement-http.mjs` is an unmounted HTTP boundary. Its imports do not expose a route or turn on writes. A host must supply a fixed HTTPS origin, its verified server-side session resolver (which returns the active organization and subject), and a protected pilot adapter. Do not mount it until real session and organization selection are verified in private staging. The included SQLite tests use only disposable synthetic fixtures.

The Preview route adapter in `preview-procurement.mjs` is **not mounted**. It additionally requires opt-in, the exact approved Preview branch and canonical Vercel deployment hostname, and explicitly injected verified app identity and isolated storage. These guards do not replace Vercel Deployment Protection. Do not mount until protected app sign-in and staging-only storage have been independently verified.
