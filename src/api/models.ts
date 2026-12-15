// Response types for the Boappa API (wapi.boappa.se). Recovered from the web app's source
// (app.boappa.se ships its source map) and checked against live responses. Only the fields the
// CLI uses are typed; `--json` prints everything the API returns.

/** Every endpoint answers with this envelope; `err` holds the message when `ok` is false. */
export interface Envelope<T> {
  ok: boolean;
  code: number;
  requestUrl: string;
  data: T;
  err: string | null;
  totalPages?: number;
}

export interface Media {
  id: string;
  kind: string;
  url: string;
  thumbUrl?: string;
}

export interface User {
  _id: string;
  name?: string;
  surname?: string;
  email?: string;
  emailSecondary?: string;
  mobile?: string;
  language?: string;
  isVerified?: boolean;
  createdAt?: string;
}

export type BoardRole =
  | "president"
  | "vicepresident"
  | "treasury"
  | "member"
  | "secretary"
  | "alternate"
  | "advisor"
  | "nominating-committee";

export interface Society {
  _id: string;
  name: string;
  status?: string;
  accountType?: string;
  organisationNumber?: string;
  typeOfSociety?: string;
  societyTypeDisplayName?: string;
  addressCo?: string;
  addressStreet?: string;
  addressZip?: string;
  addressCity?: string;
  billingUnits?: number;
  masterAdminUserId?: string;
  boardMembersList?: { userId: string; role: BoardRole }[];
  adminsList?: { userId: string; role: string }[];
  nominatingCommitteeList?: { userId: string }[];
  documentsRootFolderId?: string;
  boardDocumentsRootFolderId?: string;
  activatedAt?: string;
  createdAt?: string;
}

/** A member of a society, from GET /societies/society/{id}/users. */
export interface SocietyUser {
  _id: string;
  societyId: string;
  name?: string;
  surname?: string;
  fullName?: string;
  /** The member's units as one string, e.g. "1101, P12". */
  unitString?: string;
  avatarUrl?: string;
}

export type UnitRole = "" | "member" | "resident" | "tenant" | "relative" | "propertymanager" | "customer-rep" | "other";

export interface Unit {
  _id: string;
  societyId: string;
  title: string;
  titleLegal?: string;
  isUnassigned?: boolean;
  entranceId?: string;
  floor?: number;
  numberRooms?: number;
  size?: number;
  societyShare?: number;
  fee?: number;
  /** The API spells ownership `onwership`. */
  residentsList?: { userId: string; role: UnitRole; onwership?: number; ownership?: number }[];
}

export interface Entrance {
  _id: string;
  societyId: string;
  addressStreet?: string;
}

export interface Author {
  id: string;
  fullName: string;
  initials?: string;
  avatarUrl?: string;
}

/** A post as the feed returns it. Times are epoch milliseconds. */
export interface Post {
  id: string;
  createdAt: number;
  updatedAt: number;
  /** Who posted: "resident", "admin", "board-member", ... */
  role: string;
  message: string;
  isAlert: boolean;
  isPinned: boolean;
  isScheduled: boolean;
  author?: Author;
  society: { id: string; name: string; type?: string };
  audience?: { scope: string; groupNames: string[] };
  media: Media[];
  documents: { id: string; name?: string; filename?: string; url?: string }[];
  events: { id?: string; _id?: string; title?: string }[];
  polls: unknown[];
  likes: { count: number; viewerLiked: boolean };
  comments: { count: number; viewerCommented: boolean };
  reads?: { count: number; visible: boolean };
}

export interface PostsPage {
  items: Post[];
  nextCursor?: string | null;
}

export interface Comment {
  id: string;
  postId: string;
  createdAt: number;
  updatedAt: number;
  role: string;
  message: string;
  author: Author;
  likes: { count: number; viewerLiked: boolean };
}

export interface Discussion {
  postId: string;
  items: Comment[];
  earlierCursor: string | null;
  laterCursor: string | null;
}

export interface Notification {
  _id: string;
  type: string;
  societyId?: string;
  primaryDocId?: string;
  /** JSON text: {from, society, post, ...} depending on the type. */
  data: string;
  isRead: boolean;
  isSeen: boolean;
  /** A Date.toString() text, e.g. "Mon Dec 14 2026 08:55:15 GMT+0000 (...)". */
  createdAt: string;
  author?: Author;
  from?: Author;
}

export interface NotificationCounts {
  unseen: Record<string, number>;
  unread: Record<string, number>;
  badge: number;
}

/** A document or folder. Folders have `type: "folder"`; a section's root folder has filename "/". */
export interface Document {
  _id: string;
  name?: string;
  filename: string;
  type: string;
  /** "society" (residents), "board" (board room) or "feed" (attached to a post). */
  section: string;
  parentId?: string;
  societyId: string;
  /** Pre-signed download link on production-media.boappa.se (expires). */
  url?: string;
  description?: string;
  creatorId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Event {
  _id: string;
  title: string;
  description?: string;
  location?: string;
  isAllDay: boolean;
  startDate: string;
  endDate: string;
  attendanceEnabled?: boolean;
  societyId: string;
  userId?: string;
  attendance?: { userId: string; status?: string }[];
  documents?: { id: string; name?: string; url?: string }[];
}

export interface Contract {
  _id: string;
  title: string;
  company?: string;
  description?: string;
  running?: boolean;
  status?: string;
  startDate?: string;
  endDate?: string;
  notificationDate?: string | null;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  contactWebsite?: string;
  documents?: { id: string; name?: string; filename?: string; url?: string }[];
}

export interface Contact {
  _id: string;
  name?: string;
  title?: string;
  description?: string;
  phone?: string;
  email?: string;
  website?: string;
}

export type TicketStatus = "open" | "closed";

export interface Ticket {
  id: string;
  ticketNumber: number;
  title: string;
  description?: string;
  societyId: string;
  status: TicketStatus;
  /** "report" (felanmälan) or "question". */
  variant: string;
  unreadMessages?: number;
  authorId?: string;
  customer?: { id: string; name?: string; surname?: string };
  assignedIds?: string[];
  lastMessage?: { message: string; createdAt: string; authorId: string };
  createdAt: string;
  updatedAt: string | null;
}

/** Pages are counted from 0. */
export interface TicketsPage {
  currentPage: number;
  pages: number;
  totalItems: number;
  items: Ticket[];
}

export interface TicketMessage {
  id: string;
  ticketId: string;
  message: string;
  createdAt: string;
  author: { id: string; name?: string; surname?: string };
  documents: unknown[];
  media: unknown[];
}

export interface TicketMessagesPage {
  currentPage: number;
  pages: number;
  totalItems: number;
  items: TicketMessage[];
}

export type ConversationType = "oneonone" | "interests" | "board";
export type ConversationState = "active" | "archived" | "joinable";

export interface Conversation {
  id: string;
  type: ConversationType;
  societyId: string;
  title: string;
  unreadCount: number;
  /** Epoch milliseconds. */
  lastActivityAt: number;
  otherUserId?: string;
  lastMessage?: { text: string; authorId: string; authorFirstName?: string; hasMedia?: boolean; hasDocuments?: boolean };
}

/** Pages are counted from 1. */
export interface ConversationsPage {
  totalItems: number;
  currentPage: number;
  pages: number;
  items: Conversation[];
}

export interface ChatRoom {
  id: string;
  type: ConversationType;
  societyId: string;
  societyName?: string;
  title: string;
  isPrivate?: boolean;
  memberCount?: number;
  createdBy?: { userId: string; firstName?: string; lastName?: string };
}

export interface ChatMessage {
  id: string;
  roomId: string;
  /** Epoch milliseconds. */
  createdAt: number;
  authorId: string;
  author?: { userId: string; firstName?: string; lastName?: string };
  text: string;
  media: unknown[];
  documents: unknown[];
}

/** Newest first; `nextCursor` is the next page number. */
export interface ChatMessagesPage {
  items: ChatMessage[];
  nextCursor?: string | null;
}
