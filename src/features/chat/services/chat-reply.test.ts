import { inboxFixture, threadFixture } from "../fixtures";
import { parseInbox, parseThread } from "./chat-reply";
import { PostSchema } from "./chat-service";

jest.mock("@/shared/network/queue/engine", () => ({ enqueue: jest.fn() }));

const CH = "c0000000-0000-4000-8000-000000000001";

describe("chat replies (B5)", () => {
  it("parses the inbox and the thread", () => {
    expect(parseInbox(inboxFixture(0)).channels).toHaveLength(4);
    expect(parseThread(threadFixture(0)).messages[2]).toMatchObject({ hidden: true, body: null });
  });
  it("keeps nothing the reply did not ask for (NDPA)", () => {
    const raw = { ...threadFixture(0), messages: [{ ...threadFixture(0).messages[0], phone: "+2348012345678", email: "a@b.c", sender_id: "x" }] };
    expect(JSON.stringify(parseThread(raw))).not.toMatch(/\+234|a@b\.c|sender_id/);
  });
  it("refuses a reply of the wrong shape", () => {
    expect(() => parseInbox({ channels: [{ channel_id: "nope" }] })).toThrow();
  });
});

describe("a message, as the database checks it", () => {
  it("trims spaces, tabs and line breaks, like post_chat_message", () => {
    expect(PostSchema.parse({ p_channel_id: CH, p_body: "\n  hello \t" }).p_body).toBe("hello");
  });
  it("refuses an empty one and one over 2000 characters, in words", () => {
    expect(PostSchema.safeParse({ p_channel_id: CH, p_body: " \n " }).error?.issues[0].message).toBe("Write a message first.");
    expect(PostSchema.safeParse({ p_channel_id: CH, p_body: "x".repeat(2001) }).error?.issues[0].message).toMatch(/at most 2000/);
    expect(PostSchema.safeParse({ p_channel_id: CH, p_body: "x".repeat(2000) }).success).toBe(true);
  });
});
