import { input, password as passwordPrompt } from "@inquirer/prompts";
import { Command } from "commander";
import { styleText } from "node:util";
import { createContext } from "../context.js";
import { formatUtc } from "../output.js";
import { BoappaLoginError, LoginService } from "../auth/loginService.js";
import { getUser } from "../api/boappa.js";
import { jwtExpiresAt, parseJwtMetadata } from "../auth/sessionStore.js";

interface LoginFlags {
  email?: string;
  password?: string;
  society?: string;
}

export function loginCommand(): Command {
  return new Command("login")
    .description("Log in with email and password and cache the session token.")
    .option("-e, --email <email>", "account email (default: $BOAPPA_EMAIL, otherwise prompted)")
    .option("-p, --password <password>", "account password (default: $BOAPPA_PASSWORD, otherwise prompted)")
    .option("-s, --society <id>", "society to use by default (see 'boappa-cli societies')")
    .action(async (flags: LoginFlags) => {
      const { options, store, http, client } = createContext();
      const email =
        flags.email ?? options.email ?? (await prompt("an email (or set BOAPPA_EMAIL / pass --email)", () => input({ message: "Email:", required: true })));
      const password =
        flags.password ??
        options.password ??
        (await prompt("a password (or set BOAPPA_PASSWORD / pass --password)", () => passwordPrompt({ message: "Password:", mask: "*" })));

      const { session, user } = await new LoginService(http, store).login(email, password, flags.society);
      // The login response's user has no name; the profile does.
      const profile = await getUser(client, user._id!).catch(() => user);
      const name = [profile.name, profile.surname].filter(Boolean).join(" ");
      console.log(styleText("green", `Logged in${name ? ` as ${name}` : ""}.`));
      const expires = jwtExpiresAt(parseJwtMetadata(session.token));
      console.log(`Session expires: ${styleText("cyan", expires ? formatUtc(expires) : "not stated (the web app keeps a session 30 days)")}`);
      if (session.societyId) console.log(`Default society: ${session.societyId}`);
      else console.log(styleText("gray", "Pick a default society with 'boappa-cli societies' and 'boappa-cli use <id>'."));
      if (options.verbose) console.error(`[boappa] session written to ${store.sessionFile}`);
    });
}

/** Runs an interactive prompt, or fails fast when there is no terminal to answer it (a prompt would hang). */
function prompt(what: string, ask: () => Promise<string>): Promise<string> {
  if (!process.stdin.isTTY) throw new BoappaLoginError(`Login needs ${what}, but stdin is not a terminal.`);
  return ask();
}
