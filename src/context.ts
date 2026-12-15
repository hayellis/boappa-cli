import { BoappaClient } from "./api/client.js";
import { SessionStore, userIdFromToken } from "./auth/sessionStore.js";
import { type BoappaOptions, loadOptions } from "./config.js";
import { HttpClient } from "./http.js";

/** Everything a command needs, wired from the environment. */
export interface BoappaContext {
  options: BoappaOptions;
  store: SessionStore;
  http: HttpClient;
  client: BoappaClient;
}

export function createContext(options: BoappaOptions = loadOptions()): BoappaContext {
  const seed = options.token
    ? { token: options.token, userId: userIdFromToken(options.token), societyId: options.envSocietyId ?? null }
    : undefined;
  const store = new SessionStore(options.configDir, seed);
  const http = new HttpClient({ baseUrl: options.baseUrl, verbose: options.verbose });
  return { options, store, http, client: new BoappaClient(http, store) };
}
