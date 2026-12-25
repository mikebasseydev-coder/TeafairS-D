// Redis over HTTPS (Upstash REST; locally the serverless-redis-http sidecar), never raw TCP.
// Only _shared/cache/redis.ts imports it.
export { Redis } from "npm:@upstash/redis@1.41.1";
