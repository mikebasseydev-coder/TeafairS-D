import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { GatewayError } from "../core/errors.ts";
import { createAccountWith } from "./accounts.ts";

Deno.test("a new account: confirmed email, no password, the name in metadata", async () => {
  const seen: unknown[] = [];
  const create = createAccountWith((attrs) => {
    seen.push(attrs);
    return Promise.resolve({ error: null });
  });
  assertEquals(await create("a@example.com", "Ada Obi"), "created");
  assertEquals(seen, [{ email: "a@example.com", email_confirm: true, user_metadata: { full_name: "Ada Obi" } }]);
  assertEquals(JSON.stringify(seen).includes("password"), false);
});

Deno.test("GoTrue's 'already exists' is a retry, not a failure", async () => {
  const create = createAccountWith(() => Promise.resolve({ error: { status: 422, code: "email_exists" } }));
  assertEquals(await create("a@example.com", null), "exists");
});

Deno.test("any other failure is a 503 that names no address", async () => {
  const create = createAccountWith(() => Promise.resolve({ error: { status: 500, code: "unexpected_failure" } }));
  const e = await assertRejects(() => create("a@example.com", null), GatewayError);
  assertEquals([e.status, e.message.includes("example.com")], [503, false]);
});
