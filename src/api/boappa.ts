// Typed endpoint functions over BoappaClient. Paths, methods and bodies follow the web app's
// src/api/*.ts (see docs/api.md).
import type { BoappaClient } from "./client.js";
import type {
  ChatMessagesPage,
  ChatRoom,
  Contact,
  Contract,
  ConversationState,
  ConversationType,
  ConversationsPage,
  Discussion,
  Document,
  Entrance,
  Event,
  Notification,
  NotificationCounts,
  Post,
  PostsPage,
  Society,
  SocietyUser,
  Ticket,
  TicketMessagesPage,
  TicketStatus,
  TicketsPage,
  Unit,
  User,
} from "./models.js";

const id = (value: string) => encodeURIComponent(value);
/** Body of the `get-per-societies` list endpoints. */
const perSocieties = (societyId: string) => ({ societyIds: [societyId] });

// --- user and societies

export const getUser = (c: BoappaClient, userId: string) => c.data<User>(`/users/user/${id(userId)}`);

export const getUserSocieties = (c: BoappaClient, userId: string) =>
  c.data<Society[]>(`/societies/get-user-societies/${id(userId)}`);

export const getUserUnits = (c: BoappaClient, userId: string) => c.data<Unit[]>(`/units/get-user-units/${id(userId)}`);

export const getSociety = (c: BoappaClient, societyId: string) => c.data<Society>(`/societies/society/${id(societyId)}`);

export const getSocietyUsers = (c: BoappaClient, societyId: string) =>
  c.data<SocietyUser[]>(`/societies/society/${id(societyId)}/users`);

export const getUnits = (c: BoappaClient, societyId: string) => c.data<Unit[]>(`/units/get-per-society/${id(societyId)}`);

export const getUnit = (c: BoappaClient, unitId: string) => c.data<Unit>(`/units/unit/${id(unitId)}`);

export const getEntrances = (c: BoappaClient, societyId: string) =>
  c.data<Entrance[]>("/society-entrances/get-per-societies", { body: perSocieties(societyId) });

// --- feed

export interface FeedFilter {
  societyIds?: string[];
  search?: string;
  /** Only alerts (viktiga meddelanden). */
  alerts?: boolean;
  /** Only posts by residents. */
  resident?: boolean;
  /** Only posts by the board. */
  board?: boolean;
  cursor?: string;
}

/** Ten posts per page, newest first; pass `nextCursor` back as `cursor` for the next page. */
export const getFeed = (c: BoappaClient, f: FeedFilter) =>
  c.data<PostsPage>("/posts/feed", {
    query: {
      societiesIds: f.societyIds?.length ? f.societyIds.join(";") : undefined,
      search: f.search || undefined,
      isAlert: f.alerts || undefined,
      resident: f.resident || undefined,
      boardMember: f.board || undefined,
      cursor: f.cursor,
    },
  });

export const getPinnedPosts = (c: BoappaClient, societyIds: string[]) =>
  c.data<{ items: Post[] }>("/posts/pinned", { query: { societiesIds: societyIds.join(";") || undefined } });

export const getPost = (c: BoappaClient, postId: string) => c.data<Post>(`/posts/${id(postId)}`);

export const getDiscussion = (c: BoappaClient, postId: string, cursor?: string) =>
  c.data<Discussion>(`/comments/discussion/${id(postId)}`, { query: { cursor } });

// --- notifications

export const getNotifications = (c: BoappaClient) => c.data<Notification[]>("/notifications/list");

export const getNotificationCounts = (c: BoappaClient) =>
  c.data<NotificationCounts>("/notifications/get-user-unread-unseen-count");

// --- documents

/** Every document and folder of the society the user may see, in one flat list. */
export const getDocuments = (c: BoappaClient, societyId: string) =>
  c.data<Document[]>("/documents/get-per-societies", { body: perSocieties(societyId) });

// --- events, contracts, contacts

export const getEvents = (c: BoappaClient, societyId: string) => c.data<Event[]>(`/events/get-per-society/${id(societyId)}`);

export const getEvent = (c: BoappaClient, eventId: string) => c.data<Event>(`/events/event/${id(eventId)}`);

/** Board meetings and other board-room events (board members only). */
export const getBoardroomEvents = (c: BoappaClient, societyId: string) =>
  c.data<Event[]>("/boardroom-events/get-per-societies", { body: perSocieties(societyId) });

export const getBoardroomEvent = (c: BoappaClient, eventId: string) =>
  c.data<Event>(`/boardroom-events/event/${id(eventId)}`);

export const getContracts = (c: BoappaClient, societyId: string) =>
  c.data<Contract[]>("/contracts/get-per-societies", { body: perSocieties(societyId) });

export const getContract = (c: BoappaClient, contractId: string) => c.data<Contract>(`/contracts/contract/${id(contractId)}`);

export const getSocietyContacts = (c: BoappaClient, societyId: string) =>
  c.data<Contact[]>(`/society-contacts/get-per-society/${id(societyId)}`);

export const getBoardroomContacts = (c: BoappaClient, societyId: string) =>
  c.data<Contact[]>(`/boardroom-contacts/get-per-society/${id(societyId)}`);

// --- tickets (felanmälningar and questions to the board)

export interface TicketFilter {
  status?: TicketStatus[];
  assignedIds?: string[];
  page?: number;
}

/** Query values are comma-joined, as the web app's objToQueryString does with arrays. */
const ticketQuery = (f: TicketFilter) => ({
  page: f.page ?? 0,
  status: f.status?.length ? f.status.join(",") : undefined,
  assignedIds: f.assignedIds?.length ? f.assignedIds.join(",") : undefined,
});

/** The user's own tickets in a society. */
export const getMyTickets = (c: BoappaClient, societyId: string, f: TicketFilter = {}) =>
  c.data<TicketsPage>(`/${id(societyId)}/ticket`, { query: ticketQuery(f) });

/** Every ticket in the society, as the board sees them (board members only). */
export const getBoardTickets = (c: BoappaClient, societyId: string, f: TicketFilter = {}) =>
  c.data<TicketsPage>(`/${id(societyId)}/ticket/board`, { query: ticketQuery(f) });

export const getTicket = (c: BoappaClient, societyId: string, ticketId: string, asBoard: boolean) =>
  c.data<Ticket>(`/${id(societyId)}/ticket/${asBoard ? "board/" : ""}${id(ticketId)}`);

export const getTicketMessages = (c: BoappaClient, societyId: string, ticketId: string, asBoard: boolean, page = 0) =>
  c.data<TicketMessagesPage>(`/${id(societyId)}/ticket/${asBoard ? "board/" : ""}${id(ticketId)}/messages`, {
    query: { page },
  });

// --- chat

export const getConversations = (
  c: BoappaClient,
  q: { type: ConversationType; state?: ConversationState; societyIds?: string[]; page?: number; limit?: number },
) =>
  c.data<ConversationsPage>("/chat/conversations", {
    query: {
      type: q.type,
      state: q.state ?? "active",
      societyIds: q.societyIds?.length ? q.societyIds.join(",") : undefined,
      page: q.page ?? 1,
      limit: q.limit ?? 20,
    },
  });

export const getChatRoom = (c: BoappaClient, roomId: string) => c.data<ChatRoom>(`/chat/rooms/${id(roomId)}`);

/** Newest first; pages count from 1. */
export const getChatMessages = (c: BoappaClient, roomId: string, page = 1, limit = 20) =>
  c.data<ChatMessagesPage>(`/chat/rooms/${id(roomId)}/messages`, { query: { page, limit } });
