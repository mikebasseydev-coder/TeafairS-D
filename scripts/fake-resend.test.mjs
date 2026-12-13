// node --test scripts/fake-resend.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { codeIn, emailsFor, fakeResendServer, recipients } from "./fake-resend.mjs";

test("recipients takes one address or a list", () => {
  assert.deepEqual(recipients("Shop-Owner@RTM.local"), ["shop-owner@rtm.local"]);
  assert.deepEqual(recipients(["a@x.io", " B@x.io "]), ["a@x.io", "b@x.io"]);
  assert.deepEqual(recipients(undefined), []);
});

test("an empty filter lists every email; a part of an address filters", () => {
  const list = [{ to: ["a@x.io"] }, { to: ["shop-owner@rtm.local"] }];
  assert.equal(emailsFor(list, "").length, 2);
  assert.equal(emailsFor(list, null).length, 2);
  assert.deepEqual(emailsFor(list, "SHOP-owner"), [list[1]]);
});

test("codeIn finds the six-digit code", () => {
  assert.equal(codeIn("Your code: 418796\n\nNever share"), "418796");
  assert.equal(codeIn("no code here 12345"), null);
});

test("the server records a post, prints its code, and lists it at GET /emails", async () => {
  const lines = [];
  const server = fakeResendServer((l) => lines.push(l));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const post = await fetch(`${base}/emails`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ to: ["shop-owner@rtm.local"], subject: "Your Teafair delivery code", text: "Your code: 418796" }),
    });
    assert.equal(post.status, 200);
    assert.match(lines[0], /shop-owner@rtm\.local.*code 418796/);
    const all = await (await fetch(`${base}/emails`)).json();
    assert.equal(all.length, 1);
    assert.equal(all[0].subject, "Your Teafair delivery code");
    const none = await (await fetch(`${base}/emails?to=nobody`)).json();
    assert.equal(none.length, 0);
    const legacy = await (await fetch(`${base}/__emails?to=shop-owner@rtm.local`)).json();
    assert.equal(legacy.length, 1);
  } finally {
    server.close();
  }
});
