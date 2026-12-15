import path from "node:path";
import { readIfExists, writePrivate } from "../fs.js";

/** On-disk format of session.json. */
export interface StoredSession {
  /** The JWT the web app keeps split over the SgnPt1/SgnPt2 cookies. */
  token: string;
  userId: string | null;
  /** Society (förening) chosen at login, used when no --society is given. */
  societyId?: string | null;
  updatedAt?: string | null;
}

export interface JwtMetadata {
  iat?: number;
  exp?: number;
  [key: string]: unknown;
}

export class SessionStore {
  readonly sessionFile: string;

  /** `seed` is used when no session.json exists (e.g. $BOAPPA_TOKEN). */
  constructor(
    configDir: string,
    private readonly seed?: StoredSession,
  ) {
    this.sessionFile = path.join(configDir, "session.json");
  }

  async get(): Promise<StoredSession | null> {
    const text = await readIfExists(this.sessionFile);
    if (!text) return this.seed?.token ? { ...this.seed } : null;
    const raw = JSON.parse(text) as Partial<StoredSession>;
    if (typeof raw.token !== "string" || !raw.token) return null;
    return {
      token: raw.token,
      userId: raw.userId ?? userIdFromToken(raw.token),
      societyId: raw.societyId ?? null,
      updatedAt: raw.updatedAt ?? null,
    };
  }

  async save(session: Omit<StoredSession, "updatedAt">): Promise<StoredSession> {
    const stored: StoredSession = { ...session, updatedAt: new Date().toISOString() };
    await writePrivate(this.sessionFile, JSON.stringify(stored, null, 2));
    return stored;
  }

  async setSociety(societyId: string | null): Promise<void> {
    const current = await this.get();
    if (!current) throw new Error("No cached session.");
    await this.save({ token: current.token, userId: current.userId, societyId });
  }

  async clear(): Promise<boolean> {
    const { rm } = await import("node:fs/promises");
    try {
      await rm(this.sessionFile);
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw err;
    }
  }
}

/** Decodes a JWT payload without verifying it. Returns null for opaque (non-JWT) tokens. */
export function parseJwtMetadata(token: string | null | undefined): JwtMetadata | null {
  const payload = token?.split(".")[1];
  if (!payload) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return parsed && typeof parsed === "object" ? (parsed as JwtMetadata) : null;
  } catch {
    return null;
  }
}

export function jwtExpiresAt(meta: JwtMetadata | null): Date | null {
  return typeof meta?.exp === "number" ? new Date(meta.exp * 1000) : null;
}

/** The user id, if the token carries one (`_id`, `id`, `userId` or `sub`). */
export function userIdFromToken(token: string): string | null {
  const meta = parseJwtMetadata(token);
  for (const key of ["_id", "id", "userId", "sub"]) {
    const v = meta?.[key];
    if (typeof v === "string" && v) return v;
  }
  return null;
}
