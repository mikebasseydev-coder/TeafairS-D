// Sentry for the Edge Functions: the SDK, installed into telemetry.ts. A
// function's index.ts imports observe() from here to get Sentry; everything in
// _shared imports telemetry.ts, so the SDK is never pulled in by accident.
// The capture policy and the scrubbing are in telemetry.ts and scrub.ts.
import { Sentry } from "./deps-sentry.ts";
import { installSentry } from "./telemetry.ts";

installSentry(Sentry);

export * from "./telemetry.ts";
