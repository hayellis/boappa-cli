import { Option, type Command } from "commander";
import { styleText } from "node:util";
import { getChatMessages, getChatRoom, getConversations } from "../api/boappa.js";
import type { ChatMessage, Conversation, ConversationState, ConversationType } from "../api/models.js";
import { createContext } from "../context.js";
import { renderTable } from "../output.js";
import { type DataFlags, formatTime, hint, jsonCommand, keyValues, oneLine, parseObjectId, parsePositiveInt, printJson, societyCommand, societyContext } from "./shared.js";

const TYPE_LABELS: Record<ConversationType, string> = { oneonone: "direct", interests: "group", board: "board" };
const TYPES = Object.keys(TYPE_LABELS) as ConversationType[];

export function conversationRows(list: Conversation[]): string[][] {
  return list.map((c) => [
    c.id,
    TYPE_LABELS[c.type] ?? c.type,
    oneLine(c.title, 30),
    formatTime(c.lastActivityAt),
    c.lastMessage ? oneLine(`${c.lastMessage.authorFirstName ?? ""}: ${c.lastMessage.text || (c.lastMessage.hasMedia ? "[image]" : "[document]")}`, 55) : "-",
    c.unreadCount ? styleText("bold", String(c.unreadCount)) : "-",
  ]);
}

interface ChatsFlags extends DataFlags {
  type?: ConversationType;
  archived?: boolean;
  joinable?: boolean;
  limit: number;
  unread?: boolean;
}

export function chatsCommand(): Command {
  return societyCommand("chats")
    .description("List your chat conversations, most recent first.")
    .addOption(new Option("--type <type>", "only one kind: oneonone (direct), interests (groups), board").choices(TYPES))
    .option("--archived", "archived conversations instead of active ones")
    .option("--joinable", "group chats you can join")
    .option("--unread", "only conversations with unread messages")
    .option("--limit <n>", "conversations per kind", parsePositiveInt, 20)
    .action(async (flags: ChatsFlags) => {
      const { client, societyId } = await societyContext(flags);
      const state: ConversationState = flags.joinable ? "joinable" : flags.archived ? "archived" : "active";
      const types = flags.type ? [flags.type] : flags.joinable ? (["interests"] as ConversationType[]) : TYPES;
      const pages = await Promise.all(types.map((type) => getConversations(client, { type, state, societyIds: [societyId], limit: flags.limit })));
      const list = pages
        .flatMap((p) => p.items)
        .filter((c) => !flags.unread || c.unreadCount > 0)
        .sort((a, b) => b.lastActivityAt - a.lastActivityAt);
      if (flags.json) return printJson(list);
      if (list.length === 0) return console.log("No conversations.");
      console.log(renderTable(["ID", "Kind", "Title", "Last activity", "Last message", "Unread"], conversationRows(list)));
      const truncated = pages.some((p) => p.totalItems > p.items.length);
      if (truncated) hint(`Showing the ${flags.limit} most recent of each kind; raise --limit for more.`);
      hint("Read one: boappa-cli chat <ID>");
    });
}

export function chatMessageLines(messages: ChatMessage[]): string {
  return messages
    .map((m) => {
      const name = [m.author?.firstName, m.author?.lastName].filter(Boolean).join(" ") || m.authorId;
      const attachments = m.media.length + m.documents.length;
      const text = m.text?.trim() || (attachments ? "" : "(empty)");
      return `${styleText("bold", name)} ${styleText("gray", `${formatTime(m.createdAt)}${attachments ? ` · ${attachments} attachments` : ""}`)}${text ? `\n  ${text.replaceAll("\n", "\n  ")}` : ""}`;
    })
    .join("\n\n");
}

export function chatCommand(): Command {
  return jsonCommand("chat")
    .description("Read a chat conversation, oldest of the shown messages first.")
    .argument("<id>", "conversation ID (from 'boappa-cli chats')", parseObjectId)
    .option("--limit <n>", "how many of the latest messages to show", parsePositiveInt, 30)
    .action(async (id: string, flags: { json?: boolean; limit: number }) => {
      const { client } = createContext();
      const room = await getChatRoom(client, id);
      const messages: ChatMessage[] = [];
      for (let page = 1; messages.length < flags.limit; ) {
        const result = await getChatMessages(client, id, page, Math.min(50, flags.limit));
        messages.push(...result.items);
        const next = result.nextCursor ? Number(result.nextCursor) : NaN;
        if (!Number.isFinite(next) || result.items.length === 0) break;
        page = next;
      }
      const shown = messages.slice(0, flags.limit).reverse();
      if (flags.json) return printJson({ room, messages: shown });
      console.log(
        keyValues([
          ["Conversation", room.title],
          ["Kind", TYPE_LABELS[room.type] ?? room.type],
          ["Society", room.societyName],
          ["Members", room.memberCount || null],
          ["Started by", [room.createdBy?.firstName, room.createdBy?.lastName].filter(Boolean).join(" ")],
        ]),
      );
      if (shown.length === 0) return console.log("\nNo messages.");
      console.log();
      console.log(chatMessageLines(shown));
      if (messages.length >= flags.limit) hint(`\nThe latest ${shown.length} messages; raise --limit for more.`);
    });
}
