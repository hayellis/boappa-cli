import { Command, InvalidArgumentError, Option } from "commander";
import { readFile } from "node:fs/promises";
import { styleText } from "node:util";
import { createContext } from "../context.js";
import type { HttpMethod } from "../http.js";
import { parseObjectId, resolveSocietyId } from "./shared.js";

const METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"];

interface ApiFlags {
  method?: HttpMethod;
  query: [string, string][];
  field: [string, unknown][];
  input?: string;
  society?: string;
  include?: boolean;
  raw?: boolean;
}

/** `key=value` -> [key, value]; the value may itself contain `=`. */
export function parseKeyValue(input: string): [string, string] {
  const sep = input.indexOf("=");
  if (sep <= 0) throw new InvalidArgumentError(`Expected key=value, got '${input}'.`);
  return [input.slice(0, sep), input.slice(sep + 1)];
}

/** Field values are typed like JSON when they parse as a number, boolean, null, array or object. */
export function parseFieldValue(value: string): unknown {
  if (/^(-?\d+(\.\d+)?|true|false|null)$/.test(value) || /^[[{]/.test(value)) {
    try {
      return JSON.parse(value);
    } catch {
      // fall through: keep the string
    }
  }
  return value;
}

/** Replaces `{society}` and `{user}`, looking each up only when it is used. */
export async function fillPlaceholders(
  text: string,
  societyId: () => Promise<string>,
  userId: () => Promise<string>,
): Promise<string> {
  let out = text;
  if (out.includes("{society}")) out = out.replaceAll("{society}", await societyId());
  if (out.includes("{user}")) out = out.replaceAll("{user}", await userId());
  return out;
}

/** Rejects full URLs and adds a missing leading `/`. */
export function normalizePath(path: string): string {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) {
    throw new InvalidArgumentError(`Pass an API path, not a URL (e.g. '/societies/society/{society}'), got '${path}'.`);
  }
  return path.startsWith("/") ? path : `/${path}`;
}

const collect =
  <T>(parse: (v: string) => T) =>
  (value: string, previous: T[]) => [...previous, parse(value)];

export function apiCommand(): Command {
  return new Command("api")
    .description("Make an authenticated request to the Boappa API (wapi.boappa.se) and print the response.")
    .argument(
      "<path>",
      "API path, e.g. '/units/get-per-society/{society}' ({society} and {user} are replaced with the society and your user ID, also in -q, -f and --input)",
    )
    .addOption(
      new Option("-X, --method <method>", "HTTP method (default: GET, or POST when a body is given)")
        .choices(METHODS)
        .argParser((v) => v.toUpperCase() as HttpMethod),
    )
    .option("-q, --query <key=value>", "query parameter; repeat for more (e.g. -q page=0)", collect(parseKeyValue), [])
    .option(
      "-f, --field <key=value>",
      "JSON body field; numbers, booleans, null, arrays and objects are typed. Repeatable",
      collect((v) => {
        const [k, raw] = parseKeyValue(v);
        return [k, parseFieldValue(raw)] as [string, unknown];
      }),
      [],
    )
    .option("--input <file>", "read the JSON request body from a file ('-' for stdin)")
    .option("-s, --society <id>", "society ID for {society} (default: $BOAPPA_SOCIETY_ID, then the one chosen with 'use')", parseObjectId)
    .option("-i, --include", "print the HTTP status line and response headers")
    .option("--raw", "print the response body as received, without pretty-printing JSON")
    .addHelpText(
      "after",
      `
Examples:
  $ boappa-cli api /users/user/{user}
  $ boappa-cli api /units/get-per-society/{society}
  $ boappa-cli api /{society}/ticket/board -q page=0 -q status=open
  $ boappa-cli api /documents/get-per-societies -f 'societyIds=["{society}"]'

Most endpoints answer {ok, code, data, err}. List endpoints named get-per-societies are POSTs.`,
    )
    .action(async (path: string, flags: ApiFlags) => {
      if (flags.input !== undefined && flags.field.length > 0) {
        throw new InvalidArgumentError("Use either --input or --field, not both.");
      }
      const ctx = createContext();
      let society: Promise<string> | undefined;
      const fill = (text: string) =>
        fillPlaceholders(text, () => (society ??= resolveSocietyId(ctx, flags.society)), () => ctx.client.userId());
      const url = await fill(normalizePath(path));
      const query: [string, string][] = [];
      for (const [k, v] of flags.query) query.push([k, await fill(v)]);

      let body: unknown;
      if (flags.input !== undefined) {
        const text = await fill(flags.input === "-" ? await readStdin() : await readFile(flags.input, "utf8"));
        try {
          body = JSON.parse(text);
        } catch (err) {
          throw new InvalidArgumentError(`--input is not valid JSON: ${(err as Error).message}`);
        }
      } else if (flags.field.length > 0) {
        body = JSON.parse(await fill(JSON.stringify(Object.fromEntries(flags.field))));
      }

      const response = await ctx.client.request(url, {
        method: flags.method ?? (body === undefined ? "GET" : "POST"),
        query,
        body,
      });

      if (flags.include) {
        console.log(`HTTP ${response.status} ${response.statusText}`);
        for (const [name, value] of response.headers) console.log(`${name}: ${value}`);
        console.log();
      }
      const text = await response.text();
      if (text) console.log(flags.raw ? text : prettyJson(text));
      if (!response.ok) {
        console.error(styleText("red", `HTTP ${response.status}`));
        process.exitCode = 1;
      }
    });
}

function prettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}
