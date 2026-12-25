// The deps*.ts files are the only files that name third-party versions.
// Everything else imports from them. This one holds the light packages; the
// Sentry SDK (deps-sentry.ts), Upstash Redis (deps-redis.ts) and supabase-js
// (deps-supabase.ts) live apart so a function that needs none of them never
// has them in its module graph. 2026-12-25: building a worker with them took 4-8 s
// locally and pushed the auth-verify-claims hook past Supabase Auth's 5 s.
export { z } from "npm:zod@3";
export { Webhook } from "npm:standardwebhooks@1.0.0";
