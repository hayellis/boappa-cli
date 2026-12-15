#!/usr/bin/env node
import { Command } from "commander";
import { styleText } from "node:util";
import { BoappaLoginError } from "./auth/loginService.js";
import { BoappaAuthError } from "./auth/errors.js";
import { BoappaApiError } from "./api/client.js";
import { VERSION } from "./version.js";
import { loginCommand } from "./commands/login.js";
import { logoutCommand, statusCommand, useCommand } from "./commands/session.js";
import { apiCommand } from "./commands/api.js";
import { meCommand, membersCommand, societiesCommand, societyCommandDetail, unitsCommand } from "./commands/societies.js";
import { feedCommand, notificationsCommand, postCommand } from "./commands/feed.js";
import { documentsCommand, downloadCommand } from "./commands/documents.js";
import {
  contactsCommand,
  contractCommand,
  contractsCommand,
  eventCommand,
  eventsCommand,
} from "./commands/events.js";
import { ticketCommand, ticketsCommand } from "./commands/tickets.js";
import { chatCommand, chatsCommand } from "./commands/chat.js";
import { updateCommand } from "./commands/update.js";
import { defaultConfigDir } from "./config.js";
import { WORKER_ENV, checkForUpdates, refreshCache } from "./update.js";

// Exit quietly when the reader goes away (e.g. `boappa-cli feed | head`).
for (const stream of [process.stdout, process.stderr]) {
  stream.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EPIPE") process.exit(0);
    throw err;
  });
}

const program = new Command("boappa-cli")
  .description("Command-line client for the Boappa (boappa.se) platform.")
  .version(VERSION)
  .showHelpAfterError()
  .addCommand(loginCommand())
  .addCommand(logoutCommand())
  .addCommand(statusCommand())
  .addCommand(useCommand())
  .addCommand(apiCommand())
  .addCommand(meCommand())
  .addCommand(societiesCommand())
  .addCommand(societyCommandDetail())
  .addCommand(membersCommand())
  .addCommand(unitsCommand())
  .addCommand(feedCommand())
  .addCommand(postCommand())
  .addCommand(notificationsCommand())
  .addCommand(documentsCommand())
  .addCommand(downloadCommand())
  .addCommand(eventsCommand())
  .addCommand(eventCommand())
  .addCommand(contractsCommand())
  .addCommand(contractCommand())
  .addCommand(contactsCommand())
  .addCommand(ticketsCommand())
  .addCommand(ticketCommand())
  .addCommand(chatsCommand())
  .addCommand(chatCommand())
  .addCommand(updateCommand());

// The detached update-check process (see spawnBackgroundCheck) refreshes the cache and exits.
const workerConfigDir = process.env[WORKER_ENV];
if (workerConfigDir) {
  await refreshCache(workerConfigDir).catch(() => undefined);
  process.exit(0);
}

// Notice from the last check (at most daily, in the background); never fails the command.
// Skipped for `update`, which checks itself.
if (process.argv[2] !== "update") {
  await checkForUpdates({ current: VERSION, configDir: defaultConfigDir() }).catch(() => undefined);
}

try {
  await program.parseAsync();
} catch (err) {
  if (err instanceof Error && err.name === "ExitPromptError") {
    process.exitCode = 130; // Ctrl-C at a prompt
  } else if (err instanceof BoappaLoginError || err instanceof BoappaAuthError || err instanceof BoappaApiError) {
    console.error(styleText("red", err.message));
    process.exitCode = 1;
  } else if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
    console.error(styleText("red", "Request to Boappa timed out. Re-run with BOAPPA_VERBOSE=1 to see which call stalls."));
    process.exitCode = 1;
  } else {
    console.error(styleText("red", err instanceof Error ? err.message : String(err)));
    process.exitCode = 1;
  }
}
