import os from "node:os";
import path from "node:path";

export interface BoappaOptions {
  baseUrl: string;
  /** $BOAPPA_SOCIETY_ID (undefined when unset), preferred over the society chosen at login. */
  envSocietyId?: string;
  email?: string;
  password?: string;
  /** Seed token ($BOAPPA_TOKEN), used when no session.json is cached. */
  token?: string;
  /** Directory holding session.json. */
  configDir: string;
  verbose: boolean;
}

/** The API the production web app (app.boappa.se) talks to; staging is https://stagingapi.boappa.se. */
export const DEFAULT_BASE_URL = "https://wapi.boappa.se";

export function defaultConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  const base = env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
  return path.join(base, "boappa");
}

export function loadOptions(env: NodeJS.ProcessEnv = process.env): BoappaOptions {
  return {
    baseUrl: env.BOAPPA_BASE_URL || DEFAULT_BASE_URL,
    envSocietyId: env.BOAPPA_SOCIETY_ID || undefined,
    email: env.BOAPPA_EMAIL || undefined,
    password: env.BOAPPA_PASSWORD || undefined,
    token: env.BOAPPA_TOKEN || undefined,
    configDir: defaultConfigDir(env),
    verbose: env.BOAPPA_VERBOSE === "1",
  };
}
