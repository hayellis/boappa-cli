import type { HttpClient, HttpMethod } from "../http.js";
import { BoappaAuthError } from "../auth/errors.js";
import type { SessionStore } from "../auth/sessionStore.js";

export class BoappaApiError extends Error {
  constructor(
    readonly method: string,
    readonly path: string,
    readonly status: number,
    readonly body: string,
  ) {
    const detail = errorDetail(body);
    super(`${method} ${path} failed with HTTP ${status}${detail ? ` (${detail})` : ""}`);
    this.name = "BoappaApiError";
  }
}

/** Boappa errors are JSON like {"ok": false, "code": 400, "err": "..."}; show the message. */
export function errorDetail(body: string): string {
  try {
    const parsed = JSON.parse(body) as { err?: unknown; message?: unknown; error?: unknown; errors?: unknown };
    for (const v of [parsed.err, parsed.message, parsed.error]) if (typeof v === "string" && v) return v.slice(0, 300);
    if (parsed.errors) return JSON.stringify(parsed.errors).slice(0, 300);
  } catch {
    // not JSON
  }
  return body.trim().slice(0, 300);
}

export type QueryValue = string | number | boolean;

export interface ApiRequest {
  method?: HttpMethod;
  query?: Record<string, QueryValue | QueryValue[] | undefined> | [string, string][];
  body?: unknown;
  timeoutMs?: number;
}

/** Authenticated Boappa API client. A 401 means the login expired: there is no refresh token. */
export class BoappaClient {
  constructor(
    private readonly http: HttpClient,
    private readonly store: SessionStore,
  ) {}

  async userId(): Promise<string> {
    const session = await this.store.get();
    if (!session) throw new BoappaAuthError("Not logged in. Run 'boappa-cli login'.");
    if (!session.userId) throw new BoappaAuthError("The cached login has no user id. Run 'boappa-cli login'.");
    return session.userId;
  }

  /** Sends the request and returns the raw response, whatever its status (except 401). */
  async request(path: string, req: ApiRequest = {}): Promise<Response> {
    const session = await this.store.get();
    if (!session) throw new BoappaAuthError("Not logged in. Run 'boappa-cli login'.");
    const response = await this.http.request(withQuery(path, req.query), {
      method: req.method,
      body: req.body,
      bearerToken: session.token,
      timeoutMs: req.timeoutMs,
    });
    if (response.status === 401) {
      await response.body?.cancel();
      throw new BoappaAuthError("Your Boappa login has expired or was revoked. Run 'boappa-cli login'.", 401);
    }
    return response;
  }

  /** Sends the request and parses the JSON response; throws BoappaApiError on a non-2xx status. */
  async json<T>(path: string, req: ApiRequest = {}): Promise<T> {
    const response = await this.request(path, req);
    const text = await response.text();
    if (!response.ok) {
      throw new BoappaApiError(req.method ?? (req.body === undefined ? "GET" : "POST"), path, response.status, text);
    }
    return (text ? JSON.parse(text) : null) as T;
  }

  /**
   * Most endpoints wrap their result as {data: ...}; this returns the inner value, with terminal
   * control characters removed from every string (posts and messages are written by other users).
   */
  async data<T>(path: string, req: ApiRequest = {}): Promise<T> {
    const body = await this.json<{ data: T } | null>(path, req);
    return stripControlChars((body && typeof body === "object" && "data" in body ? body.data : body) as T);
  }
}

export function withQuery(path: string, query: ApiRequest["query"]): string {
  if (!query) return path;
  const entries: [string, string][] = Array.isArray(query)
    ? query
    : Object.entries(query).flatMap(([k, v]) =>
        v === undefined ? [] : (Array.isArray(v) ? v : [v]).map((x): [string, string] => [k, String(x)]),
      );
  if (entries.length === 0) return path;
  const sep = path.includes("?") ? "&" : "?";
  return path + sep + new URLSearchParams(entries).toString();
}

/** C0 controls except tab/newline/CR, DEL and C1 controls: the bytes that start terminal escape sequences. */
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;

/** A copy of `value` with control characters removed from every string, at any depth. */
export function stripControlChars<T>(value: T): T {
  if (typeof value === "string") return value.replace(CONTROL_CHARS, "") as T;
  if (Array.isArray(value)) return value.map((v) => stripControlChars(v)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, stripControlChars(v)])) as T;
  }
  return value;
}
