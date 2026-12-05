// The only file that names third-party versions. Everything else imports from here.
export { createClient } from "npm:@supabase/supabase-js@2";
export type { SupabaseClient } from "npm:@supabase/supabase-js@2";
export { z } from "npm:zod@3";
export { Webhook } from "npm:standardwebhooks@1.0.0";
export * as Sentry from "npm:@sentry/deno@10.76.2";
// Redis over HTTPS (Upstash REST; locally the serverless-redis-http sidecar), never raw TCP.
// Only _shared/cache/redis.ts imports it.
export { Redis } from "npm:@upstash/redis@1.41.1";
