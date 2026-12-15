import { stripVTControlCharacters } from "node:util";
import { describe, expect, it } from "vitest";
import type { Document, Event, Notification, Society, SocietyUser } from "../src/api/models.js";
import { fillPlaceholders, normalizePath } from "../src/commands/api.js";
import { assertMediaUrl, buildTree, downloadName, folderPath, renderTree, safeFileName } from "../src/commands/documents.js";
import { selectEvents, eventWhen } from "../src/commands/events.js";
import { notificationRows, notificationText, postedBy } from "../src/commands/feed.js";
import { boardRows, memberRows, societyRoles } from "../src/commands/societies.js";
import { matches, oneLine, parseObjectId } from "../src/commands/shared.js";
import { describeSession } from "../src/commands/session.js";
import { redactSensitive } from "../src/redact.js";
import { fakeJwt } from "./helpers.js";

const plain = (s: string) => stripVTControlCharacters(s);

describe("api command helpers", () => {
  it("fills {society} and {user} only when used", async () => {
    let lookups = 0;
    const society = async () => (lookups++, "s1");
    expect(await fillPlaceholders("/units/get-per-society/{society}", society, async () => "u1")).toBe("/units/get-per-society/s1");
    expect(await fillPlaceholders('{"societyIds":["{society}"],"u":"{user}"}', society, async () => "u1")).toBe('{"societyIds":["s1"],"u":"u1"}');
    expect(await fillPlaceholders("/features", society, async () => "u1")).toBe("/features");
    expect(lookups).toBe(2);
  });

  it("adds a leading slash and rejects URLs", () => {
    expect(normalizePath("features")).toBe("/features");
    expect(() => normalizePath("https://wapi.boappa.se/features")).toThrow(/not a URL/);
  });
});

describe("shared helpers", () => {
  it("validates ids", () => {
    expect(parseObjectId("0123456789ABCDEF01234567")).toBe("0123456789abcdef01234567");
    expect(() => parseObjectId("123")).toThrow();
  });

  it("matches without case or accents", () => {
    expect(matches("angsvag", "Ängsvägen 12")).toBe(true);
    expect(matches(undefined, "x")).toBe(true);
    expect(matches("zzz", "abc", null)).toBe(false);
  });

  it("flattens and shortens text", () => {
    expect(oneLine("a\n\n b   c", 4)).toBe("a b…");
    expect(oneLine("", 4)).toBe("-");
  });
});

const society: Society = {
  _id: "s1",
  name: "BRF Test",
  boardMembersList: [
    { userId: "u2", role: "member" },
    { userId: "u1", role: "president" },
  ],
  adminsList: [{ userId: "u2", role: "" }],
  nominatingCommitteeList: [{ userId: "u3" }],
};
const users: SocietyUser[] = [
  { _id: "u1", societyId: "s1", fullName: "Ada Lind", unitString: "1101" },
  { _id: "u2", societyId: "s1", fullName: "Bo Ek", unitString: "1102" },
  { _id: "u3", societyId: "s1", fullName: "Cia Al", unitString: "1103" },
];

describe("societies", () => {
  it("lists board roles in order with names", () => {
    expect(boardRows(society, new Map(users.map((u) => [u._id, u])))).toEqual([
      ["Ordförande", "Ada Lind", "1101"],
      ["Ledamot", "Bo Ek", "1102"],
    ]);
  });

  it("collects each member's roles", () => {
    expect(societyRoles(society, "u2")).toEqual(["Ledamot", "Admin"]);
    expect(societyRoles(society, "u3")).toEqual(["Valberedning"]);
    expect(memberRows(users, society)[0]).toEqual(["u1", "Ada Lind", "1101", "Ordförande"]);
  });
});

const doc = (d: Partial<Document> & { _id: string }): Document => ({
  filename: d.name ?? "x",
  type: "pdf",
  section: "society",
  societyId: "s1",
  createdAt: "2026-01-02T10:00:00.000Z",
  updatedAt: "2026-01-02T10:00:00.000Z",
  ...d,
});

describe("documents", () => {
  const docs = [
    doc({ _id: "root", filename: "/", type: "folder" }),
    doc({ _id: "f1", name: "Protokoll", type: "folder", parentId: "root" }),
    doc({ _id: "f2", name: "2026", type: "folder", parentId: "f1" }),
    doc({ _id: "d1", name: "Stämma.pdf", parentId: "f2" }),
    doc({ _id: "d2", name: "Avtal", type: "docx", parentId: "root" }),
    doc({ _id: "d3", name: "Lös fil.pdf" }),
  ];

  it("builds the tree with folders first and loose files apart", () => {
    const out = plain(renderTree(buildTree(docs)));
    expect(out.split("\n")).toEqual([
      "/ (society) 2 files · root",
      "├─ Protokoll/ 1 files · f1",
      "│  └─ 2026/ 1 files · f2",
      "│     └─ Stämma.pdf pdf · 2026-01-02 · d1",
      "└─ Avtal docx · 2026-01-02 · d2",
      "(not in any folder)",
      "└─ Lös fil.pdf pdf · 2026-01-02 · d3",
    ]);
  });

  it("names a document's folder path without the root", () => {
    expect(folderPath(docs[3]!, new Map(docs.map((d) => [d._id, d])))).toBe("Protokoll/2026");
  });

  it("makes safe file names with the type as extension", () => {
    expect(downloadName(docs[4]!)).toBe("Avtal.docx");
    expect(downloadName(docs[3]!)).toBe("Stämma.pdf");
    expect(safeFileName("../a/b:c")).toBe("__a_b_c");
    expect(safeFileName("..")).toBe("_");
    expect(downloadName({ ...docs[3]!, name: "x", type: "/../../evil" })).toBe("x.evil");
  });

  it("downloads only from boappa.se over https", () => {
    expect(assertMediaUrl("https://production-media.boappa.se/x.pdf?Signature=1").hostname).toBe("production-media.boappa.se");
    expect(() => assertMediaUrl("https://boappa.se.evil.example/x")).toThrow();
    expect(() => assertMediaUrl("http://production-media.boappa.se/x")).toThrow();
  });
});

describe("events", () => {
  const ev = (id: string, start: string, end: string, isAllDay = false): Event => ({ _id: id, title: id, isAllDay, startDate: start, endDate: end, societyId: "s1" });
  const now = new Date("2026-06-01T12:00:00Z");
  const events = [ev("past", "2026-01-01T10:00:00Z", "2026-01-01T11:00:00Z"), ev("later", "2026-08-01T10:00:00Z", "2026-08-01T11:00:00Z"), ev("ongoing", "2026-05-30T10:00:00Z", "2026-06-02T10:00:00Z")];

  it("shows upcoming and ongoing events soonest first", () => {
    expect(selectEvents(events, false, now).map((e) => e._id)).toEqual(["ongoing", "later"]);
    expect(selectEvents(events, true, now).map((e) => e._id)).toEqual(["later", "ongoing", "past"]);
  });

  it("formats all-day ranges", () => {
    expect(eventWhen(ev("a", "2026-10-09T00:00:00", "2026-10-23T00:00:00", true))).toBe("2026-10-09 – 2026-10-23");
  });
});

describe("feed and notifications", () => {
  it("shows the board instead of an author for board posts", () => {
    expect(postedBy("board-society", undefined)).toBe("Styrelsen");
    expect(postedBy("resident", { fullName: "Ada Lind" })).toBe("Ada Lind (boende)");
  });

  it("reads the notification's JSON data", () => {
    const n: Notification = {
      _id: "n1",
      type: "hey-new-posts",
      data: JSON.stringify({ from: { name: "Ada", surname: "Lind" }, post: { _id: "p1", message: "Hej\nalla" } }),
      isRead: false,
      isSeen: false,
      createdAt: "Mon Dec 14 2026 08:55:15 GMT+0000 (Coordinated Universal Time)",
      primaryDocId: "p1",
    };
    expect(notificationText(n)).toBe("Hej alla");
    const row = notificationRows([n])[0]!.map(plain);
    expect(row.slice(1)).toEqual(["New post •", "Ada Lind", "Hej alla", "p1"]);
    expect(notificationText({ ...n, data: "not json" })).toBe("-");
  });
});

describe("privacy", () => {
  it("redacts tokens at any depth", () => {
    expect(redactSensitive({ data: { _id: "u", facebookToken: "abc", nested: [{ token: "t" }], name: "Ada" } })).toEqual({
      data: { _id: "u", facebookToken: "[redacted]", nested: [{ token: "[redacted]" }], name: "Ada" },
    });
  });

  it("status never includes the token", () => {
    const token = fakeJwt({ _id: "u1", iat: 1_700_000_000 });
    const status = describeSession({ token, userId: "u1", societyId: null });
    expect(JSON.stringify(status)).not.toContain(token);
    expect(status).toMatchObject({ loggedIn: true, userId: "u1", expiresAt: null, issuedAt: "2023-11-14T22:13:20.000Z" });
  });
});
