// A secret-key RPC over plain fetch: serviceRpc() without supabase-js, for a
// function whose module graph has to stay small. Supabase Auth gives the
// auth-verify-claims hook 5 s, a new worker's build included, and supabase-js
// was about a second of that build on the local stack (2026-12-25).
//
// Same contract as db.ts: one db.rpc span per call, the arguments never on it,
// a refusal mapped by mapPostgresError with its SQLSTATE and RPC name. R46: an
// sb_secret_ key travels on apikey only; only reviewed functions call this
// (_tests/service-role-guard.test.ts).
import { requireEnv } from "./env.ts";
import { mapPostgresError, type PostgresError } from "./errors.ts";
import { secretKey, secretKeyHeaders } from "./keys.ts";
import { annotateSpan, traced } from "./telemetry.ts";

/** db.ts's Rpc, restated so this file never imports db.ts (and supabase-js). */
export type RestRpc = <T = unknown>(fn: string, args: Record<string, unknown>) => Promise<T>;

export type RestRpcConfig = { url: string; key: string; fetch?: typeof fetch };

const FUNCTION_NAME = /^[a-z_][a-z0-9_]*$/;

export function restRpc(config: RestRpcConfig): RestRpc {
  const base = config.url.replace(/\/+$/, "");
  const doFetch = config.fetch ?? fetch;
  return <T>(fn: string, args: Record<string, unknown>) =>
    traced(`rpc ${fn}`, "db.rpc", { "db.system": "postgresql", "db.operation.name": fn }, async () => {
      if (!FUNCTION_NAME.test(fn)) throw new Error(`not an RPC name: ${fn}`);
      const res = await doFetch(`${base}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: { ...secretKeyHeaders(config.key), "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(args),
      });
      const text = await res.text();
      if (!res.ok) {
        // A body that is not PostgREST's error JSON (a proxy's page) is never
        // logged: only its status.
        let error: PostgresError = { message: `HTTP ${res.status}` };
        try {
          const parsed = JSON.parse(text) as PostgresError;
          if (parsed && typeof parsed === "object") error = parsed;
        } catch { /* not JSON */ }
        if (error.code) annotateSpan({ "db.sqlstate": error.code });
        const mapped = mapPostgresError(error);
        mapped.sqlstate = error.code || undefined;
        mapped.rpcFunction = fn;
        throw mapped;
      }
      return (text === "" ? null : JSON.parse(text)) as T;
    });
}

/** The secret-key RPC from the environment, as db.ts's serviceRpc(). */
export function serviceRestRpc(): RestRpc {
  return restRpc({ url: requireEnv("SUPABASE_URL"), key: secretKey() });
}
