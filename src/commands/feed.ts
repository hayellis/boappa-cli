import { Command } from "commander";
import { styleText } from "node:util";
import { getDiscussion, getFeed, getNotificationCounts, getNotifications, getPinnedPosts, getPost } from "../api/boappa.js";
import type { Comment, Notification, Post } from "../api/models.js";
import { createContext } from "../context.js";
import { renderTable } from "../output.js";
import {
  type DataFlags,
  dash,
  formatTime,
  hint,
  jsonCommand,
  keyValues,
  oneLine,
  parseObjectId,
  parsePositiveInt,
  printJson,
  societyCommand,
  societyContext,
} from "./shared.js";

const ROLE_LABELS: Record<string, string> = {
  resident: "boende",
  admin: "admin",
  "board-member": "styrelseledamot",
  "admin-society": "Administratör",
  "board-society": "Styrelsen",
};
export const roleLabel = (role: string | undefined) => (role ? (ROLE_LABELS[role] ?? role) : "-");

/** "Anna Svensson (boende)"; posts made in the board's or the admins' name have no author. */
export function postedBy(role: string | undefined, author: { fullName?: string } | undefined): string {
  if (role === "board-society" || role === "admin-society" || !author?.fullName) return roleLabel(role);
  return `${author.fullName} (${roleLabel(role)})`;
}

function postFlags(p: Post): string {
  const flags = [p.isPinned && "pinned", p.isAlert && "alert", p.isScheduled && "scheduled"].filter(Boolean);
  return flags.length ? ` [${flags.join(", ")}]` : "";
}

export function feedRows(posts: Post[]): string[][] {
  return posts.map((p) => [
    p.id,
    formatTime(p.createdAt),
    postedBy(p.role, p.author),
    oneLine(p.message, 70) + postFlags(p),
    `${p.likes.count}♥ ${p.comments.count}💬`,
  ]);
}

interface FeedFlags extends DataFlags {
  alerts?: boolean;
  board?: boolean;
  residents?: boolean;
  pinned?: boolean;
  pages: number;
  cursor?: string;
  full?: boolean;
}

export function feedCommand(): Command {
  return societyCommand("feed")
    .description("Show the society's feed (anslagstavlan), newest first, ten posts per page.")
    .argument("[search]", "text to search for in posts")
    .option("--alerts", "only important messages (alerts)")
    .option("--board", "only posts by the board")
    .option("--residents", "only posts by residents")
    .option("--pinned", "only pinned posts")
    .option("--pages <n>", "pages of ten posts to fetch", parsePositiveInt, 1)
    .option("--cursor <cursor>", "continue from a previous page's cursor")
    .option("--full", "print each post's whole text instead of a table")
    .action(async (search: string | undefined, flags: FeedFlags) => {
      const { client, societyId } = await societyContext(flags);
      const posts: Post[] = [];
      let cursor = flags.cursor;
      if (flags.pinned) {
        posts.push(...(await getPinnedPosts(client, [societyId])).items);
        cursor = undefined;
      } else {
        for (let page = 0; page < flags.pages; page++) {
          const result = await getFeed(client, {
            societyIds: [societyId],
            search,
            alerts: flags.alerts,
            board: flags.board,
            resident: flags.residents,
            cursor,
          });
          posts.push(...result.items);
          cursor = result.nextCursor ?? undefined;
          if (!cursor) break;
        }
      }
      if (flags.json) return printJson({ items: posts, nextCursor: cursor ?? null });
      if (posts.length === 0) return console.log("No posts.");
      if (flags.full) console.log(posts.map(formatPost).join(`\n${styleText("gray", "─".repeat(60))}\n`));
      else console.log(renderTable(["ID", "Posted", "By", "Message", "Reactions"], feedRows(posts)));
      if (cursor) hint(`More: boappa-cli feed${search ? ` '${search}'` : ""} --cursor ${cursor}`);
      if (!flags.full) hint("Read a post with its comments: boappa-cli post <ID>");
    });
}

export function formatPost(p: Post): string {
  const head = keyValues([
    ["Posted", `${formatTime(p.createdAt)}${p.updatedAt && p.updatedAt !== p.createdAt ? ` (edited ${formatTime(p.updatedAt)})` : ""}`],
    ["By", postedBy(p.role, p.author) + postFlags(p)],
    ["Society", p.society?.name],
    ["Audience", p.audience && p.audience.scope !== "society" ? `${p.audience.scope}${p.audience.groupNames.length ? `: ${p.audience.groupNames.join(", ")}` : ""}` : null],
    ["Reactions", `${p.likes.count} likes, ${p.comments.count} comments${p.reads?.visible ? `, read by ${p.reads.count}` : ""}`],
    ["Images", p.media.length ? String(p.media.length) : null],
    ["Documents", p.documents.length ? p.documents.map((d) => d.name ?? d.filename ?? d.id).join(", ") : null],
    ["Events", p.events.length ? p.events.map((e) => e.title ?? e.id ?? e._id).join(", ") : null],
    ["Polls", p.polls.length ? String(p.polls.length) : null],
    ["ID", p.id],
  ]);
  return `${head}\n\n${p.message.trim()}`;
}

export function commentLines(comments: Comment[]): string {
  return comments
    .map((c) => `${styleText("bold", postedBy(c.role, c.author))} ${styleText("gray", `${formatTime(c.createdAt)}${c.likes.count ? ` · ${c.likes.count}♥` : ""}`)}\n  ${c.message.trim().replaceAll("\n", "\n  ")}`)
    .join("\n\n");
}

export function postCommand(): Command {
  return jsonCommand("post")
    .description("Show a post with its comments.")
    .argument("<id>", "post ID (from 'boappa-cli feed')", parseObjectId)
    .action(async (id: string, flags: { json?: boolean }) => {
      const { client } = createContext();
      const [post, discussion] = await Promise.all([getPost(client, id), getDiscussion(client, id)]);
      const comments = [...discussion.items];
      // Load earlier comments until the whole discussion is there.
      for (let cursor = discussion.earlierCursor; cursor; ) {
        const page = await getDiscussion(client, id, cursor);
        comments.unshift(...page.items);
        cursor = page.earlierCursor;
      }
      if (flags.json) return printJson({ post, comments });
      console.log(formatPost(post));
      if (comments.length > 0) {
        console.log(`\n${styleText("bold", `Comments (${comments.length})`)}\n`);
        console.log(commentLines(comments));
      }
    });
}

// --- notifications

const NOTIFICATION_LABELS: Record<string, string> = {
  "hey-new-posts": "New post",
  "hey-new-comments": "New comment",
  "hey-new-likes": "New like",
  "new-ticket": "New ticket",
  "new-ticket-message": "Ticket message",
  "new-ticket-message-from-board": "Reply from the board",
  "ticket-assigned": "Ticket assigned",
  "society-request-member": "Membership request",
  "contract-monitoring": "Contract reminder",
};

interface NotificationData {
  from?: { name?: string; surname?: string };
  society?: { name?: string };
  post?: { _id?: string; message?: string };
  comment?: { message?: string };
  ticket?: { title?: string; ticketNumber?: number };
  contract?: { title?: string };
  title?: string;
  message?: string;
}

export function parseNotificationData(n: Notification): NotificationData {
  try {
    const parsed: unknown = JSON.parse(n.data);
    return parsed && typeof parsed === "object" ? (parsed as NotificationData) : {};
  } catch {
    return {};
  }
}

export function notificationText(n: Notification): string {
  const d = parseNotificationData(n);
  return oneLine(
    d.post?.message ?? d.comment?.message ?? (d.ticket?.title && `#${d.ticket.ticketNumber ?? "?"} ${d.ticket.title}`) ?? d.contract?.title ?? d.title ?? d.message,
    60,
  );
}

export function notificationRows(list: Notification[]): string[][] {
  return list.map((n) => {
    const d = parseNotificationData(n);
    const from = n.from?.fullName ?? n.author?.fullName ?? ([d.from?.name, d.from?.surname].filter(Boolean).join(" ") || undefined);
    const label = NOTIFICATION_LABELS[n.type] ?? n.type;
    return [
      formatTime(n.createdAt),
      n.isRead ? label : styleText("bold", `${label} •`),
      dash(from),
      notificationText(n),
      dash(n.primaryDocId),
    ];
  });
}

export function notificationsCommand(): Command {
  return jsonCommand("notifications")
    .description("Show your notifications, newest first.")
    .option("--unread", "only unread notifications")
    .option("--limit <n>", "how many to show", parsePositiveInt, 20)
    .option("--counts", "only show unread/unseen counts per type")
    .action(async (flags: { json?: boolean; unread?: boolean; limit: number; counts?: boolean }) => {
      const { client } = createContext();
      if (flags.counts) {
        const counts = await getNotificationCounts(client);
        if (flags.json) return printJson(counts);
        const types = [...new Set([...Object.keys(counts.unread ?? {}), ...Object.keys(counts.unseen ?? {})])];
        const rows = types
          .map((t) => [NOTIFICATION_LABELS[t] ?? t, String(counts.unread?.[t] ?? 0), String(counts.unseen?.[t] ?? 0)])
          .filter((r) => r[1] !== "0" || r[2] !== "0");
        if (rows.length === 0) return console.log("Nothing unread.");
        return console.log(renderTable(["Type", "Unread", "Unseen"], rows));
      }
      const all = await getNotifications(client);
      const shown = all
        .filter((n) => !flags.unread || !n.isRead)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, flags.limit);
      if (flags.json) return printJson(shown);
      if (shown.length === 0) return console.log(flags.unread ? "No unread notifications." : "No notifications.");
      console.log(renderTable(["When", "Type", "From", "About", "Refers to"], notificationRows(shown)));
      hint(`${shown.length} of ${all.length}${flags.unread ? " (unread only)" : ""}. 'Refers to' is a post or ticket ID.`);
    });
}
