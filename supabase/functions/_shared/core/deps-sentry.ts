// The Sentry SDK, apart from deps.ts: only observability.ts imports it, so a
// function that imports telemetry.ts alone never builds or evaluates it.
export * as Sentry from "npm:@sentry/deno@10.76.2";
