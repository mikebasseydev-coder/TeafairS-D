// A fake Resend for local runs (the Playwright app run, Spec B §11, and
// `pnpm dev:redmi`): the local functions post their emails here instead of to
// Resend (RESEND_API_URL, written by api-test-env.mjs --app), and the tests
// and the developer read them back. Test target only, never a real inbox. It
// listens on every interface, because the edge runtime (Docker) reaches it at
// host.docker.internal; on the phone, `adb reverse` brings it to
// 127.0.0.1:8097.
//   POST /emails          what Resend's API takes; recorded, answered 200
//   GET  /emails          every email recorded, newest first (?to= filters)
//   GET  /__emails?to=x   the emails sent to x, newest last (the tests' read)
// Each email is also printed to this terminal with any six-digit code, so a
// sign-in or delivery code can be read without opening a browser. Emails live
// in memory: a restart empties the inbox.
import { createServer } from "node:http";

const port = Number(process.env.FAKE_RESEND_PORT ?? 8097);
const sent = [];

/** Resend takes `to` as one address or a list. */
export function recipients(to) {
  return (Array.isArray(to) ? to : to == null ? [] : [to]).map((t) => String(t).trim().toLowerCase()).filter(Boolean);
}

/** The emails for `to` (a part of an address, any case); all of them when it is empty. */
export function emailsFor(list, to) {
  const q = (to ?? "").trim().toLowerCase();
  return q ? list.filter((e) => e.to.some((t) => t.includes(q))) : list.slice();
}

/** The first six-digit code in an email's text, for the terminal line. */
export function codeIn(text) {
  return /\b(\d{6})\b/.exec(String(text ?? ""))?.[1] ?? null;
}

function json(res, body) {
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body, null, 2));
}

export function fakeResendServer(log = console.log) {
  return createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (req.method === "GET" && path === "/") return void res.writeHead(200).end("fake resend");
    if (req.method === "GET" && path === "/__emails") return json(res, emailsFor(sent, url.searchParams.get("to")));
    if (req.method === "GET" && path === "/emails") return json(res, emailsFor(sent, url.searchParams.get("to")).reverse());
    if (req.method === "POST" && path === "/emails") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        try {
          const e = JSON.parse(body);
          const id = `fake-${sent.length + 1}`;
          const email = { id, to: recipients(e.to), subject: e.subject ?? "", text: e.text ?? "", at: Date.now() };
          sent.push(email);
          const code = codeIn(email.text);
          log(`email ${id} to ${email.to.join(", ") || "(nobody)"}: "${email.subject}"${code ? `  code ${code}` : ""}`);
          json(res, { id });
        } catch {
          res.writeHead(400).end();
        }
      });
      return;
    }
    res.writeHead(404).end();
  });
}

// run as a script (not when a test imports it)
if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/fake-resend.mjs")) {
  fakeResendServer().listen(port, "0.0.0.0", () => console.log(`fake resend on ${port}: read the emails at http://127.0.0.1:${port}/emails`));
}
