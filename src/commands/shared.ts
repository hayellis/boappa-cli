import { Command, InvalidArgumentError } from "commander";
import { styleText } from "node:util";
import { type BoappaContext, createContext } from "../context.js";
import { getUserSocieties } from "../api/boappa.js";
import type { SocietyUser } from "../api/models.js";
import { redactSensitive } from "../redact.js";
import { BoappaApiError } from "../api/client.js";

export function parsePositiveInt(value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new InvalidArgumentError("Must be a positive integer.");
  return n;
}

/** Boappa ids are 24-character hex MongoDB ObjectIds. */
export function parseObjectId(value: string): string {
  const v = value.trim();
  if (!/^[0-9a-f]{24}$/i.test(v)) throw new InvalidArgumentError(`'${value}' is not a Boappa id (24 hex characters).`);
  return v.toLowerCase();
}

export interface DataFlags {
  society?: string;
  json?: boolean;
}

/** A command that reads one society's data: adds `-s/--society` and `--json`. */
export function societyCommand(name: string): Command {
  return jsonCommand(name).option(
    "-s, --society <id>",
    "society ID (default: $BOAPPA_SOCIETY_ID, then the one chosen with 'boappa-cli use', then your only society)",
    parseObjectId,
  );
}

/** A command with `--json`. */
export function jsonCommand(name: string): Command {
  return new Command(name).option("--json", "print the raw API response as JSON");
}

/**
 * The society to read: --society, then $BOAPPA_SOCIETY_ID, then the one saved with `use`,
 * then the user's only society. With several and none chosen, asks the user to pick one.
 */
export async function resolveSocietyId(ctx: BoappaContext, flag?: string): Promise<string> {
  if (flag) return flag;
  if (ctx.options.envSocietyId) return ctx.options.envSocietyId;
  const session = await ctx.store.get();
  if (session?.societyId) return session.societyId;
  const societies = await getUserSocieties(ctx.client, await ctx.client.userId());
  if (societies.length === 1) return societies[0]!._id;
  if (societies.length === 0) throw new Error("Your account isn't a member of any society.");
  const list = societies.map((s) => `  ${s._id}  ${s.name}`).join("\n");
  throw new Error(`You're a member of several societies; pick one with --society or 'boappa-cli use <id>':\n${list}`);
}

/** Context plus the society the command should read. */
export async function societyContext(flags: DataFlags): Promise<BoappaContext & { societyId: string }> {
  const ctx = createContext();
  return { ...ctx, societyId: await resolveSocietyId(ctx, flags.society) };
}

/** Prints JSON with tokens and other secrets blanked (see src/redact.ts). */
export function printJson(value: unknown): void {
  console.log(JSON.stringify(redactSensitive(value), null, 2));
}

/** `-` for null, undefined and empty strings. */
export function dash(value: string | number | null | undefined): string {
  return value === null || value === undefined || value === "" ? "-" : String(value);
}

/** Aligned `Label:  value` lines; rows with an empty value are left out. */
export function keyValues(rows: [string, string | number | null | undefined][]): string {
  const shown = rows.filter(([, v]) => v !== null && v !== undefined && v !== "");
  const width = Math.max(0, ...shown.map(([k]) => k.length));
  return shown.map(([k, v]) => `${styleText("bold", `${k}:`.padEnd(width + 1))}  ${v}`).join("\n");
}

const timeFormat = new Intl.DateTimeFormat("sv-SE", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
const dateFormat = new Intl.DateTimeFormat("sv-SE", { year: "numeric", month: "2-digit", day: "2-digit" });

function toDate(value: string | number | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Local time `2026-12-14 09:55`; accepts ISO text, Date.toString() text or epoch ms. */
export function formatTime(value: string | number | null | undefined): string {
  const d = toDate(value);
  return d ? timeFormat.format(d) : "-";
}

/** Local date `2026-12-14`. */
export function formatDate(value: string | number | null | undefined): string {
  const d = toDate(value);
  return d ? dateFormat.format(d) : "-";
}

/** One line of at most `max` characters, whitespace collapsed. */
export function oneLine(text: string | null | undefined, max = 60): string {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  if (!flat) return "-";
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** The user's display name from a society's user list, or the id when it isn't there. */
export function userName(users: Map<string, SocietyUser>, userId: string | null | undefined): string {
  if (!userId) return "-";
  const u = users.get(userId);
  return u ? (u.fullName ?? ([u.name, u.surname].filter(Boolean).join(" ") || userId)) : userId;
}

export function indexUsers(users: SocietyUser[]): Map<string, SocietyUser> {
  return new Map(users.map((u) => [u._id, u]));
}

/** Text matching for local search: case- and accent-insensitive substring. */
export function matches(search: string | undefined, ...fields: (string | number | null | undefined)[]): boolean {
  if (!search) return true;
  const norm = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const needle = norm(search.trim());
  return fields.some((f) => f !== null && f !== undefined && norm(String(f)).includes(needle));
}

export function hint(text: string): void {
  console.log(styleText("gray", text));
}

/** The web app treats 403 and 404 from these endpoints as "not allowed". */
export const isDenied = (err: unknown): boolean => err instanceof BoappaApiError && (err.status === 403 || err.status === 404);

/** Turns a 403/404 from a board-room endpoint into a clear message. */
export async function boardOnly<T>(what: string, request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (err) {
    if (isDenied(err)) {
      throw new Error(`Only board members can see ${what} (the API answered ${(err as BoappaApiError).status}).`);
    }
    throw err;
  }
}

export function parseNonNegativeInt(value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new InvalidArgumentError("Must be zero or a positive integer.");
  return n;
}
