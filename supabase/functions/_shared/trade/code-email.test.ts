import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import type { Email } from "../messaging/resend.ts";
import { tradeCodeEmail, tradeCodeSender } from "./code-email.ts";

Deno.test("the email carries the code in its body, never its subject", () => {
  const e = tradeCodeEmail("owner@example.com", "042917", "k");
  assertEquals(e.subject.includes("042917"), false);
  assertEquals(e.text.includes("042917") && e.html.includes("042917"), true);
  assertEquals(e.subject, "Your Teafair delivery code");
});

Deno.test("only a six-digit code is ever worded", () => {
  assertThrows(() => tradeCodeEmail("a@b.co", "<b>1</b>", "k"));
  assertThrows(() => tradeCodeEmail("a@b.co", "1234", "k"));
});

Deno.test("each email is keyed on its code, so a retry never sends twice", async () => {
  const sent: Email[] = [];
  const send = tradeCodeSender((e) => {
    sent.push(e);
    return Promise.resolve();
  });
  await send("owner@example.com", "123456", "c1");
  assertEquals([sent.length, sent[0].to, sent[0].idempotencyKey], [1, "owner@example.com", "trade-code:c1"]);
});
