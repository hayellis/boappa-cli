import type { HttpClient } from "../http.js";
import type { SessionStore, StoredSession } from "./sessionStore.js";

export class BoappaLoginError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "BoappaLoginError";
  }
}

/** Response of POST /users/login (only the fields the CLI uses). */
export interface LoginResponse {
  data?: {
    token?: string;
    user?: { _id?: string; name?: string; surname?: string; email?: string; isVerified?: boolean } | null;
  } | null;
}

export interface LoginResult {
  session: StoredSession;
  user: NonNullable<NonNullable<LoginResponse["data"]>["user"]>;
}

/**
 * Email/password login, as the web app does it: POST /users/login {email, password}
 * -> {data: {token, user}}. There is no refresh token and no second factor; the web app
 * keeps the JWT in cookies for 30 days and logs out on a 401.
 */
export class LoginService {
  constructor(
    private readonly http: HttpClient,
    private readonly store: SessionStore,
  ) {}

  async login(email: string, password: string, societyId?: string | null): Promise<LoginResult> {
    // The web app lower-cases the address before sending it.
    const response = await this.http.request("/users/login", {
      body: { email: email.trim().toLowerCase(), password },
      timeoutMs: 30_000,
    });
    if (!response.ok) throw new BoappaLoginError(await describeFailure(response), response.status);
    const body = (await response.json().catch(() => null)) as LoginResponse | null;
    const token = body?.data?.token;
    const user = body?.data?.user;
    if (!token || !user?._id) throw new BoappaLoginError("The login response had no token or user.");

    const previous = await this.store.get();
    const keepSociety = previous?.userId === user._id ? (previous.societyId ?? null) : null;
    const session = await this.store.save({ token, userId: user._id, societyId: societyId ?? keepSociety });
    return { session, user };
  }
}

async function describeFailure(response: Response): Promise<string> {
  // The API answers the same way for a wrong password and an unverified address.
  const reason =
    response.status === 400 || response.status === 401 || response.status === 403
      ? "Login rejected: wrong email or password, or the address has not been verified."
      : `Login failed with HTTP ${response.status}.`;
  const detail = (await response.text().catch(() => "")).slice(0, 300).trim();
  return detail ? `${reason} (${detail})` : reason;
}
