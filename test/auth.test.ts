import { readFile, stat } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BoappaLoginError, LoginService } from "../src/auth/loginService.js";
import { SessionStore, parseJwtMetadata, userIdFromToken } from "../src/auth/sessionStore.js";
import { HttpClient } from "../src/http.js";
import { fakeJwt, mockFetch, tempDir } from "./helpers.js";

let dir: string;
let cleanup: () => Promise<void>;
beforeEach(async () => ({ dir, cleanup } = await tempDir()));
afterEach(() => cleanup());

const setup = () => {
  const m = mockFetch();
  const http = new HttpClient({ baseUrl: "https://wapi.example", fetch: m.fetch });
  const store = new SessionStore(dir);
  return { m, store, service: new LoginService(http, store) };
};

describe("LoginService", () => {
  it("posts the lower-cased email and caches the token and user id", async () => {
    const { m, store, service } = setup();
    const token = fakeJwt({ _id: "u1", iat: 1 });
    m.reply(200, { ok: true, data: { token, user: { _id: "u1", name: "Ada" } } });

    const result = await service.login(" Ada@Example.SE ", "secret");

    expect(m.captured[0]).toMatchObject({ method: "POST", path: "/users/login", body: { email: "ada@example.se", password: "secret" } });
    expect(m.captured[0]!.headers.get("Authorization")).toBeNull();
    expect(result.session).toMatchObject({ token, userId: "u1", societyId: null });
    expect(await store.get()).toMatchObject({ token, userId: "u1" });
    expect((await stat(store.sessionFile)).mode & 0o777).toBe(0o600);
  });

  it("keeps the chosen society when the same user logs in again", async () => {
    const { m, store, service } = setup();
    await store.save({ token: "old", userId: "u1", societyId: "s1" });
    m.reply(200, { data: { token: "new", user: { _id: "u1" } } });
    expect((await service.login("a@b.se", "pw")).session.societyId).toBe("s1");
  });

  it("drops the chosen society when another user logs in", async () => {
    const { m, store, service } = setup();
    await store.save({ token: "old", userId: "u1", societyId: "s1" });
    m.reply(200, { data: { token: "new", user: { _id: "u2" } } });
    expect((await service.login("a@b.se", "pw")).session.societyId).toBeNull();
  });

  it("rejects a failed login without caching anything", async () => {
    const { m, store, service } = setup();
    m.reply(401, { ok: false, code: 401, err: "Unauthorized" });
    await expect(service.login("a@b.se", "wrong")).rejects.toBeInstanceOf(BoappaLoginError);
    expect(await store.get()).toBeNull();
  });

  it("rejects a response without a token", async () => {
    const { m, service } = setup();
    m.reply(200, { data: { user: { _id: "u1" } } });
    await expect(service.login("a@b.se", "pw")).rejects.toThrow(/no token/);
  });
});

describe("SessionStore", () => {
  it("falls back to the seed token when no session is cached", async () => {
    const store = new SessionStore(dir, { token: "t", userId: "u", societyId: "s" });
    expect(await store.get()).toMatchObject({ token: "t", userId: "u", societyId: "s" });
  });

  it("sets and clears the default society", async () => {
    const store = new SessionStore(dir);
    await store.save({ token: "t", userId: "u", societyId: null });
    await store.setSociety("s9");
    expect(JSON.parse(await readFile(store.sessionFile, "utf8"))).toMatchObject({ token: "t", userId: "u", societyId: "s9" });
    expect(await store.clear()).toBe(true);
    expect(await store.get()).toBeNull();
    expect(await store.clear()).toBe(false);
  });
});

describe("JWT helpers", () => {
  it("reads the user id the way Boappa tokens carry it", () => {
    expect(userIdFromToken(fakeJwt({ userEmail: "x", userId: "abc", _id: "abc", iat: 1 }))).toBe("abc");
    expect(userIdFromToken("opaque")).toBeNull();
    expect(parseJwtMetadata("not.a-jwt.x")).toBeNull();
  });
});
