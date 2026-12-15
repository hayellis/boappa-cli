import type { Command } from "commander";
import { styleText } from "node:util";
import {
  getBoardroomContacts,
  getBoardroomEvent,
  getBoardroomEvents,
  getContract,
  getContracts,
  getEvent,
  getEvents,
  getSocietyContacts,
  getSocietyUsers,
} from "../api/boappa.js";
import type { Contact, Contract, Event } from "../api/models.js";
import { createContext } from "../context.js";
import { downloadFile } from "./documents.js";
import { renderTable } from "../output.js";
import {
  type DataFlags,
  boardOnly,
  dash,
  formatDate,
  formatTime,
  hint,
  indexUsers,
  jsonCommand,
  keyValues,
  matches,
  oneLine,
  parseObjectId,
  printJson,
  societyCommand,
  societyContext,
  userName,
} from "./shared.js";

export function eventWhen(e: Event): string {
  if (e.isAllDay) {
    const start = formatDate(e.startDate);
    const end = formatDate(e.endDate);
    return start === end ? `${start} (all day)` : `${start} – ${end}`;
  }
  const start = formatTime(e.startDate);
  const end = formatTime(e.endDate);
  return end.slice(0, 10) === start.slice(0, 10) ? `${start}–${end.slice(11)}` : `${start} – ${end}`;
}

export function eventRows(events: Event[]): string[][] {
  return events.map((e) => [
    e._id,
    eventWhen(e),
    oneLine(e.title, 50),
    oneLine(e.location, 30),
    e.attendanceEnabled ? String(e.attendance?.length ?? 0) : "-",
  ]);
}

/** Upcoming events (not yet ended) soonest first, or with `all` every event, newest first. */
export function selectEvents(events: Event[], all: boolean, now = new Date()): Event[] {
  const byStart = (a: Event, b: Event) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime();
  return all ? [...events].sort(byStart).reverse() : events.filter((e) => new Date(e.endDate) >= now).sort(byStart);
}

export function eventsCommand(): Command {
  return societyCommand("events")
    .description("List the society's upcoming events (or board-room events with --board).")
    .option("--all", "include past events, newest first")
    .option("--board", "board-room events, such as board meetings (board members only)")
    .action(async (flags: DataFlags & { all?: boolean; board?: boolean }) => {
      const { client, societyId } = await societyContext(flags);
      const events = flags.board
        ? await boardOnly("board-room events", getBoardroomEvents(client, societyId))
        : await getEvents(client, societyId);
      const shown = selectEvents(events, !!flags.all);
      if (flags.json) return printJson(shown);
      if (shown.length === 0) return console.log(flags.all ? "No events." : "No upcoming events (use --all for past ones).");
      console.log(renderTable(["ID", "When", "Title", "Location", "Attending"], eventRows(shown)));
      hint(`Details: boappa-cli event <ID>${flags.board ? " --board" : ""}`);
    });
}

export function eventCommand(): Command {
  return societyCommand("event")
    .description("Show an event.")
    .argument("<id>", "event ID (from 'boappa-cli events')", parseObjectId)
    .option("--board", "the ID is a board-room event")
    .action(async (id: string, flags: DataFlags & { board?: boolean }) => {
      const { client, societyId } = await societyContext(flags);
      const event = flags.board ? await boardOnly("board-room events", getBoardroomEvent(client, id)) : await getEvent(client, id);
      if (flags.json) return printJson(event);
      const users = indexUsers(await getSocietyUsers(client, societyId).catch(() => []));
      console.log(
        keyValues([
          ["Title", event.title],
          ["When", eventWhen(event)],
          ["Location", event.location],
          ["Created by", event.userId ? userName(users, event.userId) : null],
          ["Attending", event.attendanceEnabled ? (event.attendance ?? []).map((a) => userName(users, a.userId)).join(", ") || "nobody yet" : null],
          ["Documents", (event.documents ?? []).map((d) => d.name ?? d.id).join(", ")],
          ["ID", event._id],
        ]),
      );
      if (event.description?.trim()) console.log(`\n${event.description.trim()}`);
    });
}

// --- contracts

export function contractRows(contracts: Contract[]): string[][] {
  return contracts.map((c) => [
    c._id,
    oneLine(c.title, 40),
    dash(c.company),
    c.startDate ? formatDate(c.startDate) : "-",
    c.running ? "running" : c.endDate ? formatDate(c.endDate) : "-",
    dash(c.status),
  ]);
}

export function contractsCommand(): Command {
  return societyCommand("contracts")
    .description("List the society's contracts with suppliers (board members only).")
    .argument("[search]", "text to match in title, company or description")
    .action(async (search: string | undefined, flags: DataFlags) => {
      const { client, societyId } = await societyContext(flags);
      const contracts = await boardOnly("contracts", getContracts(client, societyId));
      const shown = contracts
        .filter((c) => matches(search, c.title, c.company, c.description))
        .sort((a, b) => a.title.localeCompare(b.title, "sv"));
      if (flags.json) return printJson(shown);
      if (shown.length === 0) return console.log("No matching contracts.");
      console.log(renderTable(["ID", "Title", "Company", "Start", "End", "Status"], contractRows(shown)));
      hint("Details: boappa-cli contract <ID>");
    });
}

export function contractCommand(): Command {
  return jsonCommand("contract")
    .description("Show a contract with its contact details and documents.")
    .argument("<id>", "contract ID (from 'boappa-cli contracts')", parseObjectId)
    .option("--save <dir>", "also download the contract's documents into this directory")
    .action(async (id: string, flags: { json?: boolean; save?: string }) => {
      const { client } = createContext();
      const c = await boardOnly("contracts", getContract(client, id));
      if (flags.save) {
        for (const d of c.documents ?? []) {
          const type = (d.filename ?? d.name ?? "").split(".").pop() ?? "";
          console.error(await downloadFile({ name: d.name, filename: d.filename ?? d.name ?? d.id, type, url: d.url }, flags.save, false));
        }
      }
      if (flags.json) return printJson(c);
      console.log(
        keyValues([
          ["Title", c.title],
          ["Company", c.company],
          ["Status", c.status],
          ["Start", c.startDate ? formatDate(c.startDate) : null],
          ["End", c.running ? "running (no end date)" : c.endDate ? formatDate(c.endDate) : null],
          ["Reminder", c.notificationDate ? formatDate(c.notificationDate) : null],
          ["Contact", c.contactName],
          ["Email", c.contactEmail],
          ["Phone", c.contactPhone],
          ["Website", c.contactWebsite],
          ["Documents", (c.documents ?? []).map((d) => `${d.name ?? d.filename ?? "-"} (${d.id})`).join(", ")],
          ["ID", c._id],
        ]),
      );
      if (c.description?.trim()) console.log(`\n${c.description.trim()}`);
    });
}

// --- contacts

export function contactRows(contacts: Contact[]): string[][] {
  return contacts.map((c) => [dash(c.name), dash(c.title), dash(c.phone), dash(c.email), dash(c.website)]);
}

export function contactsCommand(): Command {
  return societyCommand("contacts")
    .description("List the society's contacts (property manager, caretaker, ...), or the board room's with --board.")
    .option("--board", "the board room's contacts (board members only)")
    .option("--details", "also print each contact's description")
    .action(async (flags: DataFlags & { board?: boolean; details?: boolean }) => {
      const { client, societyId } = await societyContext(flags);
      const contacts = flags.board
        ? await boardOnly("board-room contacts", getBoardroomContacts(client, societyId))
        : await getSocietyContacts(client, societyId);
      if (flags.json) return printJson(contacts);
      if (contacts.length === 0) return console.log("No contacts.");
      console.log(renderTable(["Name", "Title", "Phone", "Email", "Website"], contactRows(contacts)));
      if (flags.details) {
        for (const c of contacts.filter((c) => c.description?.trim())) {
          console.log(`\n${styleText("bold", c.name ?? "-")}\n${c.description!.trim()}`);
        }
      }
    });
}
