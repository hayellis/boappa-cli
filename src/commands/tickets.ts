import { Option, type Command } from "commander";
import { styleText } from "node:util";
import { BoappaApiError } from "../api/client.js";
import { getBoardTickets, getMyTickets, getSocietyUsers, getTicket, getTicketMessages } from "../api/boappa.js";
import type { Ticket, TicketMessage, TicketStatus, TicketsPage } from "../api/models.js";
import type { BoappaClient } from "../api/client.js";
import { renderTable } from "../output.js";
import {
  type DataFlags,
  dash,
  formatTime,
  hint,
  indexUsers,
  oneLine,
  parseNonNegativeInt,
  parseObjectId,
  printJson,
  societyCommand,
  societyContext,
  keyValues,
  userName,
} from "./shared.js";

const VARIANTS: Record<string, string> = { report: "felanmälan", question: "fråga" };
const variant = (v: string) => VARIANTS[v] ?? v;

export function ticketRows(tickets: Ticket[]): string[][] {
  return tickets.map((t) => [
    String(t.ticketNumber),
    t.status === "open" ? styleText("yellow", "open") : "closed",
    variant(t.variant),
    oneLine(t.title, 45),
    dash([t.customer?.name, t.customer?.surname].filter(Boolean).join(" ")),
    formatTime(t.createdAt),
    t.unreadMessages ? styleText("bold", String(t.unreadMessages)) : "-",
    t.id,
  ]);
}

interface TicketsFlags extends DataFlags {
  status: "open" | "closed" | "all";
  mine?: boolean;
  assigned?: boolean;
  page: number;
}

/** Board members see every ticket; others get a 403 there and see only their own. */
async function listTickets(client: BoappaClient, societyId: string, f: TicketsFlags): Promise<{ page: TicketsPage; asBoard: boolean }> {
  const status: TicketStatus[] = f.status === "all" ? ["open", "closed"] : [f.status];
  if (!f.mine) {
    try {
      const assignedIds = f.assigned ? [await client.userId()] : undefined;
      return { page: await getBoardTickets(client, societyId, { status, assignedIds, page: f.page }), asBoard: true };
    } catch (err) {
      if (!(err instanceof BoappaApiError && err.status === 403)) throw err;
      if (f.assigned) throw new Error("Only board members have tickets assigned to them.");
    }
  }
  return { page: await getMyTickets(client, societyId, { status, page: f.page }), asBoard: false };
}

export function ticketsCommand(): Command {
  return societyCommand("tickets")
    .description("List tickets (felanmälningar and questions to the board): all of them for board members, otherwise your own.")
    .addOption(new Option("--status <status>", "ticket status").choices(["open", "closed", "all"]).default("open"))
    .option("--mine", "only tickets you reported")
    .option("--assigned", "only tickets assigned to you (board)")
    .option("--page <n>", "page to show, from 0", parseNonNegativeInt, 0)
    .action(async (flags: TicketsFlags) => {
      const { client, societyId } = await societyContext(flags);
      const { page, asBoard } = await listTickets(client, societyId, flags);
      if (flags.json) return printJson(page);
      if (page.items.length === 0) return console.log(`No ${flags.status === "all" ? "" : `${flags.status} `}tickets.`);
      console.log(renderTable(["#", "Status", "Kind", "Title", "Reported by", "Created", "Unread", "ID"], ticketRows(page.items)));
      const more = page.currentPage + 1 < page.pages ? ` (next: --page ${page.currentPage + 1})` : "";
      hint(`Page ${page.currentPage + 1} of ${Math.max(page.pages, 1)}, ${page.totalItems} tickets${asBoard ? "" : " you reported"}${more}`);
      hint(`Read one: boappa-cli ticket <ID or #>${asBoard ? "" : " --mine"}`);
    });
}

export function ticketMessageLines(messages: TicketMessage[], users: Map<string, { fullName?: string }>): string {
  return messages
    .map((m) => {
      const name = [m.author?.name, m.author?.surname].filter(Boolean).join(" ") || users.get(m.author?.id)?.fullName || m.author?.id || "-";
      const attachments = m.documents.length + m.media.length;
      return `${styleText("bold", name)} ${styleText("gray", `${formatTime(m.createdAt)}${attachments ? ` · ${attachments} attachments` : ""}`)}\n  ${(m.message ?? "").trim().replaceAll("\n", "\n  ")}`;
    })
    .join("\n\n");
}

async function findTicketByNumber(client: BoappaClient, societyId: string, number: number, mine: boolean): Promise<Ticket | undefined> {
  for (let page = 0; ; page++) {
    const { page: result } = await listTickets(client, societyId, { status: "all", mine, page });
    const hit = result.items.find((t) => t.ticketNumber === number);
    if (hit) return hit;
    if (page + 1 >= result.pages || result.items.length === 0) return undefined;
  }
}

export function ticketCommand(): Command {
  return societyCommand("ticket")
    .description("Show a ticket with its conversation.")
    .argument("<id>", "ticket ID, or its number (#) from 'boappa-cli tickets'")
    .option("--mine", "read it as the reporter rather than as the board")
    .action(async (idOrNumber: string, flags: DataFlags & { mine?: boolean }) => {
      const { client, societyId } = await societyContext(flags);
      let id = idOrNumber;
      if (/^\d+$/.test(idOrNumber)) {
        const t = await findTicketByNumber(client, societyId, Number(idOrNumber), !!flags.mine);
        if (!t) throw new Error(`No ticket number ${idOrNumber}.`);
        id = t.id;
      } else {
        id = parseObjectId(idOrNumber);
      }
      let asBoard = !flags.mine;
      let ticket: Ticket;
      try {
        ticket = await getTicket(client, societyId, id, asBoard);
      } catch (err) {
        if (!(asBoard && err instanceof BoappaApiError && err.status === 403)) throw err;
        asBoard = false;
        ticket = await getTicket(client, societyId, id, false);
      }
      const messages: TicketMessage[] = [];
      for (let page = 0; ; page++) {
        const result = await getTicketMessages(client, societyId, id, asBoard, page);
        messages.push(...result.items);
        if (page + 1 >= result.pages || result.items.length === 0) break;
      }
      messages.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      if (flags.json) return printJson({ ticket, messages });
      const users = indexUsers(await getSocietyUsers(client, societyId).catch(() => []));
      console.log(
        keyValues([
          ["Ticket", `#${ticket.ticketNumber} ${ticket.title}`],
          ["Status", ticket.status],
          ["Kind", variant(ticket.variant)],
          ["Reported by", [ticket.customer?.name, ticket.customer?.surname].filter(Boolean).join(" ") || userName(users, ticket.authorId)],
          ["Created", formatTime(ticket.createdAt)],
          ["ID", ticket.id],
        ]),
      );
      // The first message usually repeats the description.
      if (ticket.description?.trim() && ticket.description.trim() !== messages[0]?.message?.trim()) {
        console.log(`\n${ticket.description.trim()}`);
      }
      if (messages.length > 0) {
        console.log(`\n${styleText("bold", `Messages (${messages.length})`)}\n`);
        console.log(ticketMessageLines(messages, users));
      }
    });
}
