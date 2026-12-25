import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { GatewayError } from "./errors.ts";
import { restRpc } from "./rest-rpc.ts";

type Seen = { url: string; init: RequestInit };

function fakeFetch(status: number, body: string, seen: Seen[] = []): typeof fetch {
  return ((url: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(url), init: init ?? {} });
    return Promise.resolve(new Response(body, { status }));
  }) as typeof fetch;
}

Deno.test("posts the arguments to /rest/v1/rpc/<fn> and returns the JSON result", async () => {
  const seen: Seen[] = [];
  const rpc = restRpc({ url: "http://kong:8000/", key: "sb_secret_abc", fetch: fakeFetch(200, '{"tenant_ids":[]}', seen) });
  const out = await rpc("access_token_claims", { p_user_id: "u", p_methods: ["password"] });
  assertEquals(out, { tenant_ids: [] });
  assertEquals(seen[0].url, "http://kong:8000/rest/v1/rpc/access_token_claims");
  assertEquals(seen[0].init.method, "POST");
  assertEquals(JSON.parse(String(seen[0].init.body)), { p_user_id: "u", p_methods: ["password"] });
});

Deno.test("R46: an sb_secret_ key goes on apikey only; a legacy JWT also as Bearer", async () => {
  const seen: Seen[] = [];
  await restRpc({ url: "http://x", key: "sb_secret_abc", fetch: fakeFetch(200, "null", seen) })("f", {});
  await restRpc({ url: "http://x", key: "eyJlegacy", fetch: fakeFetch(200, "null", seen) })("f", {});
  const h0 = seen[0].init.headers as Record<string, string>;
  const h1 = seen[1].init.headers as Record<string, string>;
  assertEquals([h0.apikey, h0.authorization], ["sb_secret_abc", undefined]);
  assertEquals([h1.apikey, h1.authorization], ["eyJlegacy", "Bearer eyJlegacy"]);
});

Deno.test("a database refusal maps like serviceRpc(): status, SQLSTATE and RPC name", async () => {
  const rpc = restRpc({ url: "http://x", key: "k", fetch: fakeFetch(403, '{"code":"42501","message":"forbidden","details":null}') });
  const e = await assertRejects(() => rpc("access_token_claims", {}), GatewayError);
  assertEquals([e.status, e.code, e.sqlstate, e.rpcFunction], [403, "FORBIDDEN", "42501", "access_token_claims"]);
});

Deno.test("a non-JSON failure is a 500 that keeps no response text", async () => {
  const rpc = restRpc({ url: "http://x", key: "k", fetch: fakeFetch(502, "<html>bad gateway</html>") });
  const e = await assertRejects(() => rpc("f", {}), GatewayError);
  assertEquals(e.status, 500);
  assertEquals(e.message.includes("bad gateway"), false);
});

Deno.test("refuses a function name that is not a plain identifier", async () => {
  const rpc = restRpc({ url: "http://x", key: "k", fetch: fakeFetch(200, "null") });
  await assertRejects(() => rpc("../auth/v1/admin", {}), Error, "not an RPC name");
});
