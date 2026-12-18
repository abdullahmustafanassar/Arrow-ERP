# ERP staging procurement verification

This one-off Vercel build check is inert unless Vercel reports both environments as Preview, branch `ops/erp-staging-procurement-check`, and `ERP_ONEOFF_PROCUREMENT_TOKEN` is set. It pins the existing isolated ERP staging Turso host. It refuses to run if any known pilot schema already exists. Provision a dedicated, one-day read/write token for that database only and scope it to that exact Vercel branch. Never set this token in production or use it as a runtime application secret.

The build applies the two additive SQL files inside a single rollback-only transaction. It checks a fictional 12.50 EGP order, denial of other-organization and self-approval, independent approval, exact receipt, replay rejection, and exactly three audit events. A second connection verifies the pilot schema was rolled back before the build reports success.

Independently check the isolated ERP staging contents after the build and remove the exact Preview environment variable. No staging schema, application route, hosted sign-in or real business data is enabled by this check.
