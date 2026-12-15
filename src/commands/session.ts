import { Command } from "commander";
import { styleText } from "node:util";
import { createContext } from "../context.js";
import { formatUtc } from "../output.js";
import { getUser, getUserSocieties } from "../api/boappa.js";
import { jwtExpiresAt, parseJwtMetadata, type StoredSession } from "../auth/sessionStore.js";
import { BoappaAuthError } from "../auth/errors.js";
import { keyValues, parseObjectId, printJson } from "./shared.js";

export interface SessionStatus {
  loggedIn: boolean;
  userId: string | null;
  societyId: string | null;
  issuedAt: string | null;
  /** Null when the token has no `exp` claim (Boappa's don't); the web app keeps it for 30 days. */
  expiresAt: string | null;
  updatedAt: string | null;
}

export function describeSession(session: StoredSession): SessionStatus {
  const meta = parseJwtMetadata(session.token);
  const expires = jwtExpiresAt(meta);
  return {
    loggedIn: true,
    userId: session.userId,
    societyId: session.societyId ?? null,
    issuedAt: typeof meta?.iat === "number" ? new Date(meta.iat * 1000).toISOString() : null,
    expiresAt: expires ? expires.toISOString() : null,
    updatedAt: session.updatedAt ?? null,
  };
}

export function statusCommand(): Command {
  return new Command("status")
    .description("Show the cached login and check that the API still accepts it.")
    .option("--json", "print machine-readable JSON")
    .option("--offline", "don't call the API")
    .action(async (flags: { json?: boolean; offline?: boolean }) => {
      const { store, client } = createContext();
      const session = await store.get();
      if (!session) {
        if (flags.json) printJson({ loggedIn: false, sessionFile: store.sessionFile });
        else console.log(styleText("yellow", "Not logged in. Run 'boappa-cli login'."));
        process.exitCode = 1;
        return;
      }
      const status = describeSession(session);
      let user: { name: string; email?: string } | null = null;
      let valid: boolean | null = null;
      if (!flags.offline && session.userId) {
        try {
          const u = await getUser(client, session.userId);
          user = { name: [u.name, u.surname].filter(Boolean).join(" "), email: u.email };
          valid = true;
        } catch (err) {
          if (!(err instanceof BoappaAuthError)) throw err;
          valid = false;
        }
      }
      if (flags.json) return printJson({ ...status, valid, user, sessionFile: store.sessionFile });

      console.log(
        keyValues([
          ["User", user ? `${user.name}${user.email ? ` <${user.email}>` : ""}` : status.userId],
          ["User ID", status.userId],
          ["Society", status.societyId ?? "(not chosen; see 'boappa-cli use')"],
          ["Logged in", status.issuedAt ? formatUtc(new Date(status.issuedAt)) : null],
          ["Expires", status.expiresAt ? formatUtc(new Date(status.expiresAt)) : "no expiry in the token"],
          [
            "Session",
            valid === null ? "not checked" : valid ? styleText("green", "valid") : styleText("red", "rejected by the API"),
          ],
        ]),
      );
      if (valid === false) {
        console.log(styleText("yellow", "Run 'boappa-cli login'."));
        process.exitCode = 1;
      }
    });
}

export function logoutCommand(): Command {
  return new Command("logout").description("Forget the cached login.").action(async () => {
    const { store } = createContext();
    console.log((await store.clear()) ? "Logged out." : "Not logged in.");
  });
}

export function useCommand(): Command {
  return new Command("use")
    .description("Choose the society that commands read when no --society is given.")
    .argument("[societyId]", "society ID (from 'boappa-cli societies'); omit to clear the choice", parseObjectId)
    .action(async (societyId: string | undefined) => {
      const { store, client } = createContext();
      if (!(await store.get())) throw new BoappaAuthError("Not logged in. Run 'boappa-cli login'.");
      if (societyId) {
        const societies = await getUserSocieties(client, await client.userId());
        const society = societies.find((s) => s._id === societyId);
        if (!society) {
          const list = societies.map((s) => `  ${s._id}  ${s.name}`).join("\n");
          throw new Error(`You aren't a member of society ${societyId}. Your societies:\n${list}`);
        }
        await store.setSociety(societyId);
        console.log(`Using ${styleText("cyan", society.name)} (${societyId}).`);
      } else {
        await store.setSociety(null);
        console.log("Cleared the default society.");
      }
    });
}
