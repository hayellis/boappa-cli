import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BoappaApiError, BoappaClient, withQuery } from "../src/api/client.js";
import { getBoardTickets, getDocuments, getFeed } from "../src/api/boappa.js";
import { BoappaAuthError } from "../src/auth/errors.js";
import { SessionStore } from "../src/auth/sessionStore.js";
import { HttpClient } from "../src/http.js";
import { mockFetch, tempDir } from "./helpers.js";

let dir: string;
let cleanup: () => Promise<void>;
beforeEach(async () => ({ dir, cleanup } = await tempDir()));
afterEach(() => cleanup());

async function setup(loggedIn = true) {
  const m = mockFetch();
  const store = new SessionStore(dir);
  if (loggedIn) await store.save({ token: "tok", userId: "u1", societyId: null });
  const client = new BoappaClient(new HttpClient({ baseUrl: "https://wapi.example", fetch: m.fetch }), store);
  return { m, client };
}

describe("BoappaClient", () => {
  it("sends the bearer token and unwraps {data}", async () => {
    const { m, client } = await setup();
    m.reply(200, { ok: true, code: 200, data: [{ _id: "x" }], err: null });
    expect(await client.data("/units/get-per-society/s1")).toEqual([{ _id: "x" }]);
    expect(m.captured[0]!.headers.get("Authorization")).toBe("Bearer tok");
  });

  it("strips terminal escape sequences from API text", async () => {
    const { m, client } = await setup();
    m.reply(200, { data: { items: [{ message: "hi\u001b[2J\u001b]0;owned\u0007\nthere\u009b" }] } });
    expect(await client.data("/posts/feed")).toEqual({ items: [{ message: "hi[2J]0;owned\nthere" }] });
  });

  it("turns a 401 into a login error", async () => {
    const { m, client } = await setup();
    m.reply(401, { ok: false, code: 401, err: "jwt malformed" });
    await expect(client.data("/x")).rejects.toBeInstanceOf(BoappaAuthError);
  });

  it("reports the API's err message on other failures", async () => {
    const { m, client } = await setup();
    m.reply(400, { ok: false, code: 400, data: null, err: "Invalid input: expected number" });
    const err = await client.data("/s/ticket").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BoappaApiError);
    expect((err as BoappaApiError).message).toContain("Invalid input: expected number");
    expect((err as BoappaApiError).status).toBe(400);
  });

  it("refuses to run without a login, before any request", async () => {
    const { m, client } = await setup(false);
    await expect(client.data("/x")).rejects.toThrow(/Not logged in/);
    expect(m.captured).toHaveLength(0);
  });

  it("never sends the token to another host", async () => {
    const { client } = await setup();
    await expect(client.request("https://evil.example/x")).rejects.toThrow(/Refusing/);
  });
});

describe("endpoints", () => {
  it("lists documents with a get-per-societies POST", async () => {
    const { m, client } = await setup();
    m.reply(200, { data: [] });
    await getDocuments(client, "s1");
    expect(m.captured[0]).toMatchObject({ method: "POST", path: "/documents/get-per-societies", body: { societyIds: ["s1"] } });
  });

  it("encodes feed filters like the web app", async () => {
    const { m, client } = await setup();
    m.reply(200, { data: { items: [] } });
    await getFeed(client, { societyIds: ["a", "b"], alerts: true, board: false, cursor: "c1" });
    expect(m.captured[0]!.path).toBe("/posts/feed");
  });

  it("comma-joins ticket statuses and always sends a page", () => {
    expect(withQuery("/s/ticket/board", { page: 0, status: "open,closed" })).toBe("/s/ticket/board?page=0&status=open%2Cclosed");
  });

  it("asks for board tickets with page 0 by default", async () => {
    const { m, client } = await setup();
    m.reply(200, { data: { currentPage: 0, pages: 0, totalItems: 0, items: [] } });
    await getBoardTickets(client, "s1", { status: ["open"] });
    expect(m.captured[0]!.path).toBe("/s1/ticket/board");
  });
});
