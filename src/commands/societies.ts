import type { Command } from "commander";
import { styleText } from "node:util";
import { getSociety, getSocietyUsers, getUnits, getUser, getUserSocieties, getUserUnits, getEntrances } from "../api/boappa.js";
import type { BoardRole, Entrance, Society, SocietyUser, Unit } from "../api/models.js";
import { createContext } from "../context.js";
import { renderTable } from "../output.js";
import {
  type DataFlags,
  dash,
  formatDate,
  hint,
  indexUsers,
  jsonCommand,
  keyValues,
  matches,
  printJson,
  societyCommand,
  societyContext,
  userName,
} from "./shared.js";

export const BOARD_ROLES: Record<BoardRole, string> = {
  president: "Ordförande",
  vicepresident: "Vice ordförande",
  treasury: "Kassör",
  secretary: "Sekreterare",
  member: "Ledamot",
  alternate: "Suppleant",
  advisor: "Adjungerad",
  "nominating-committee": "Valberedning",
};

const SOCIETY_TYPES: Record<string, string> = {
  housing_cooperative: "Bostadsrättsförening",
  housing_cooperative_construction: "Bostadsrättsförening (nyproduktion)",
  homeowners_association: "Samfällighetsförening",
  non_profit_association: "Ideell förening",
  economic_association: "Ekonomisk förening",
  neighbourhood: "Grannskap",
  apartment_building: "Hyreshus",
  boat_club: "Båtklubb",
  shared: "Delad",
};

const boardRole = (role: string) => BOARD_ROLES[role as BoardRole] ?? role;

export function societyRows(societies: Society[], current: string | null | undefined): string[][] {
  return societies.map((s) => [
    s._id === current ? styleText("green", `${s._id} *`) : s._id,
    s.name,
    dash(s.organisationNumber),
    dash([s.addressStreet, s.addressCity].filter(Boolean).join(", ")),
    dash(s.billingUnits),
  ]);
}

export function societiesCommand(): Command {
  return jsonCommand("societies")
    .description("List the societies (föreningar) you're a member of.")
    .action(async (flags: { json?: boolean }) => {
      const { client, store } = createContext();
      const societies = await getUserSocieties(client, await client.userId());
      if (flags.json) return printJson(societies);
      if (societies.length === 0) return console.log("You aren't a member of any society.");
      const current = (await store.get())?.societyId;
      console.log(renderTable(["ID", "Name", "Org no", "Address", "Units"], societyRows(societies, current)));
      if (!current && societies.length > 1) hint("Pick a default with 'boappa-cli use <ID>'.");
    });
}

/** Board members in role order, with names from the society's user list. */
export function boardRows(society: Society, users: Map<string, SocietyUser>): string[][] {
  const order = Object.keys(BOARD_ROLES);
  return [...(society.boardMembersList ?? [])]
    .sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role))
    .map((m) => [boardRole(m.role), userName(users, m.userId), dash(users.get(m.userId)?.unitString)]);
}

export function societyDetails(s: Society, users: Map<string, SocietyUser>, unitCount: number): string {
  return keyValues([
    ["Name", s.name],
    ["ID", s._id],
    ["Org no", s.organisationNumber],
    ["Type", SOCIETY_TYPES[s.societyTypeDisplayName ?? ""] ?? s.societyTypeDisplayName ?? s.typeOfSociety],
    ["Address", [s.addressCo && `c/o ${s.addressCo}`, s.addressStreet, [s.addressZip, s.addressCity].filter(Boolean).join(" ")].filter(Boolean).join(", ")],
    ["Account", [s.accountType, s.status].filter(Boolean).join(", ")],
    ["Members", users.size],
    ["Units", unitCount],
    ["Admins", (s.adminsList ?? []).map((a) => userName(users, a.userId)).join(", ")],
    ["Nominating committee", (s.nominatingCommitteeList ?? []).map((a) => userName(users, a.userId)).join(", ")],
    ["Active since", s.activatedAt ? formatDate(s.activatedAt) : null],
  ]);
}

export function societyCommandDetail(): Command {
  return societyCommand("society")
    .description("Show a society: address, board, admins and counts.")
    .action(async (flags: DataFlags) => {
      const { client, societyId } = await societyContext(flags);
      const [society, users, units] = await Promise.all([
        getSociety(client, societyId),
        getSocietyUsers(client, societyId),
        getUnits(client, societyId),
      ]);
      if (flags.json) return printJson(society);
      const index = indexUsers(users);
      console.log(societyDetails(society, index, units.length));
      const board = boardRows(society, index);
      if (board.length > 0) {
        console.log();
        console.log(renderTable(["Board role", "Name", "Units"], board));
      }
    });
}

/** Roles a user holds in the society: board role, admin, nominating committee. */
export function societyRoles(society: Society, userId: string): string[] {
  const roles: string[] = [];
  for (const m of society.boardMembersList ?? []) if (m.userId === userId) roles.push(boardRole(m.role));
  if (society.adminsList?.some((a) => a.userId === userId)) roles.push("Admin");
  if (society.nominatingCommitteeList?.some((a) => a.userId === userId) && !roles.includes(BOARD_ROLES["nominating-committee"])) {
    roles.push(BOARD_ROLES["nominating-committee"]);
  }
  return roles;
}

export function memberRows(users: SocietyUser[], society: Society): string[][] {
  return users.map((u) => [u._id, dash(u.fullName ?? [u.name, u.surname].filter(Boolean).join(" ")), dash(u.unitString), dash(societyRoles(society, u._id).join(", "))]);
}

export function membersCommand(): Command {
  return societyCommand("members")
    .description("List the society's members with their units and roles.")
    .argument("[search]", "text to match in name or unit")
    .option("--board", "only board members, admins and the nominating committee")
    .action(async (search: string | undefined, flags: DataFlags & { board?: boolean }) => {
      const { client, societyId } = await societyContext(flags);
      const [society, users] = await Promise.all([getSociety(client, societyId), getSocietyUsers(client, societyId)]);
      const shown = users
        .filter((u) => matches(search, u.fullName, u.name, u.surname, u.unitString))
        .filter((u) => !flags.board || societyRoles(society, u._id).length > 0)
        .sort((a, b) => (a.fullName ?? "").localeCompare(b.fullName ?? "", "sv"));
      if (flags.json) return printJson(shown);
      if (shown.length === 0) return console.log("No matching members.");
      console.log(renderTable(["ID", "Name", "Units", "Roles"], memberRows(shown, society)));
      hint(`${shown.length} of ${users.length} members`);
    });
}

const unitRole = (role: string) =>
  ({ member: "medlem", resident: "boende", tenant: "hyresgäst", relative: "anhörig", propertymanager: "förvaltare", "customer-rep": "kundrepresentant", other: "annan" })[role] ?? role;

/** Up to three residents with their roles, then "+N more". */
export function residentsCell(u: Unit, users: Map<string, SocietyUser>, max = 3): string {
  const list = (u.residentsList ?? []).map((r) => `${userName(users, r.userId)}${r.role ? ` (${unitRole(r.role)})` : ""}`);
  if (list.length === 0) return "-";
  return list.length > max ? `${list.slice(0, max).join(", ")} +${list.length - max} more` : list.join(", ");
}

/** Units in title order, with the entrance address and residents' names. */
export function unitRows(units: Unit[], users: Map<string, SocietyUser>, entrances: Map<string, Entrance>): string[][] {
  return [...units]
    .sort((a, b) => a.title.localeCompare(b.title, "sv", { numeric: true }))
    .map((u) => [
      u._id,
      u.title,
      dash(u.titleLegal),
      dash(u.entranceId ? entrances.get(u.entranceId)?.addressStreet : undefined),
      dash(u.floor),
      u.numberRooms ? String(u.numberRooms) : "-",
      u.size ? `${u.size} m²` : "-",
      residentsCell(u, users),
    ]);
}

export function unitsCommand(): Command {
  return societyCommand("units")
    .description("List the society's units (apartments, parking spaces, ...) and who lives there.")
    .argument("[search]", "text to match in unit number, legal number, address or resident name")
    .option("--mine", "only your own units")
    .action(async (search: string | undefined, flags: DataFlags & { mine?: boolean }) => {
      const { client, societyId } = await societyContext(flags);
      const [units, users, entrances] = await Promise.all([
        flags.mine ? client.userId().then((uid) => getUserUnits(client, uid)) : getUnits(client, societyId),
        getSocietyUsers(client, societyId),
        getEntrances(client, societyId),
      ]);
      const index = indexUsers(users);
      const byEntrance = new Map(entrances.map((e) => [e._id, e]));
      const shown = units
        .filter((u) => u.societyId === societyId)
        .filter((u) =>
          matches(
            search,
            u.title,
            u.titleLegal,
            u.entranceId ? byEntrance.get(u.entranceId)?.addressStreet : undefined,
            ...(u.residentsList ?? []).map((r) => userName(index, r.userId)),
          ),
        );
      if (flags.json) return printJson(shown);
      if (shown.length === 0) return console.log("No matching units.");
      console.log(renderTable(["ID", "Unit", "Legal no", "Entrance", "Floor", "Rooms", "Size", "Residents"], unitRows(shown, index, byEntrance)));
      hint(`${shown.length} of ${units.length} units`);
    });
}

export function meCommand(): Command {
  return jsonCommand("me")
    .description("Show your profile, societies and units.")
    .action(async (flags: { json?: boolean }) => {
      const { client } = createContext();
      const userId = await client.userId();
      const [user, societies, units] = await Promise.all([getUser(client, userId), getUserSocieties(client, userId), getUserUnits(client, userId)]);
      if (flags.json) return printJson({ user, societies: societies.map((s) => ({ _id: s._id, name: s.name })), units });
      const names = new Map(societies.map((s) => [s._id, s.name]));
      console.log(
        keyValues([
          ["Name", [user.name, user.surname].filter(Boolean).join(" ")],
          ["ID", user._id],
          ["Email", user.email],
          ["Mobile", user.mobile],
          ["Verified", user.isVerified === undefined ? null : user.isVerified ? "yes" : "no"],
          ["Member since", user.createdAt ? formatDate(user.createdAt) : null],
        ]),
      );
      if (societies.length > 0) {
        console.log();
        console.log(
          renderTable(
            ["Society", "Roles"],
            societies.map((s) => [s.name, dash(societyRoles(s, userId).join(", ") || "Medlem")]),
          ),
        );
      }
      if (units.length > 0) {
        console.log();
        console.log(
          renderTable(
            ["Unit", "Legal no", "Society", "Size", "Your role"],
            units.map((u) => [
              u.title,
              dash(u.titleLegal),
              dash(names.get(u.societyId)),
              u.size ? `${u.size} m²` : "-",
              dash(unitRole(u.residentsList?.find((r) => r.userId === userId)?.role ?? "")),
            ]),
          ),
        );
      }
    });
}
