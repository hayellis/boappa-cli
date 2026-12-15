import { Command, InvalidArgumentError, Option } from "commander";
import { mkdir, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { styleText } from "node:util";
import { getDocuments } from "../api/boappa.js";
import type { Document } from "../api/models.js";
import { renderTable } from "../output.js";
import { type DataFlags, formatDate, hint, matches, parseObjectId, printJson, societyCommand, societyContext } from "./shared.js";

export type Section = "society" | "board" | "feed";

export interface DocNode {
  doc: Document;
  children: DocNode[];
}

export const isFolder = (d: Document) => d.type === "folder";
export const docName = (d: Document) => d.name || (d.filename === "/" ? "/" : d.filename);

/**
 * Builds each section's folder tree from `parentId`. Roots are documents without a parent (or
 * whose parent isn't visible to the user); folders sort before files, then by name.
 */
export function buildTree(docs: Document[]): DocNode[] {
  const nodes = new Map(docs.map((d) => [d._id, { doc: d, children: [] as DocNode[] }]));
  const roots: DocNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.doc.parentId ? nodes.get(node.doc.parentId) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  const sort = (list: DocNode[]) => {
    list.sort((a, b) => Number(isFolder(b.doc)) - Number(isFolder(a.doc)) || docName(a.doc).localeCompare(docName(b.doc), "sv", { numeric: true }));
    for (const n of list) sort(n.children);
  };
  sort(roots);
  return roots;
}

/** `Styrelse/Protokoll/2024`: the folder names above a document, without the root "/". */
export function folderPath(doc: Document, byId: Map<string, Document>): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  for (let p = doc.parentId ? byId.get(doc.parentId) : undefined; p && !seen.has(p._id); p = p.parentId ? byId.get(p.parentId) : undefined) {
    seen.add(p._id);
    if (p.filename !== "/") parts.unshift(docName(p));
  }
  return parts.join("/");
}

function countFiles(node: DocNode): number {
  return node.children.reduce((n, c) => n + (isFolder(c.doc) ? countFiles(c) : 1), 0);
}

/** An indented tree: folders with their file counts, files with type and date and an ID to download. */
export function renderTree(roots: DocNode[], maxDepth = Infinity, showFiles = true): string {
  const lines: string[] = [];
  const walk = (node: DocNode, prefix: string, last: boolean, depth: number) => {
    const d = node.doc;
    const branch = depth === 0 ? "" : last ? "└─ " : "├─ ";
    const label = isFolder(d)
      ? `${styleText("bold", d.filename === "/" ? `/ (${d.section})` : `${docName(d)}/`)} ${styleText("gray", `${countFiles(node)} files · ${d._id}`)}`
      : `${docName(d)} ${styleText("gray", `${d.type} · ${formatDate(d.createdAt)} · ${d._id}`)}`;
    lines.push(prefix + branch + label);
    if (depth >= maxDepth) return;
    const kids = showFiles ? node.children : node.children.filter((c) => isFolder(c.doc));
    const childPrefix = depth === 0 ? "" : prefix + (last ? "   " : "│  ");
    kids.forEach((c, i) => walk(c, childPrefix, i === kids.length - 1, depth + 1));
  };
  const folders = roots.filter((r) => isFolder(r.doc));
  const loose = roots.filter((r) => !isFolder(r.doc));
  folders.forEach((r) => walk(r, "", true, 0));
  if (loose.length > 0 && showFiles) {
    // Files without a (visible) parent folder; the web app doesn't list these.
    lines.push(styleText("bold", "(not in any folder)"));
    loose.forEach((r, i) => walk(r, "", i === loose.length - 1, 1));
  }
  return lines.join("\n");
}

function findNode(roots: DocNode[], id: string): DocNode | undefined {
  for (const r of roots) {
    if (r.doc._id === id) return r;
    const found = findNode(r.children, id);
    if (found) return found;
  }
  return undefined;
}

interface DocumentsFlags extends DataFlags {
  /** Default: "society" for the tree, "all" for a search. */
  section?: Section | "all";
  folder?: string;
  depth?: number;
  foldersOnly?: boolean;
}

export function documentsCommand(): Command {
  return societyCommand("documents")
    .description("Browse the society's documents as a folder tree, or search them by name.")
    .argument("[search]", "list documents whose name, folder or type matches, instead of the tree")
    .addOption(
      new Option("--section <section>", "'society' (residents' documents, the default for the tree), 'board' (the board room), 'feed' (attached to posts) or 'all' (the default for a search)")
        .choices(["society", "board", "feed", "all"]),
    )
    .option("--folder <id>", "show only this folder", parseObjectId)
    .option("--depth <n>", "folder levels to show", (v) => {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0) throw new InvalidArgumentError("Must be zero or a positive integer.");
      return n;
    })
    .option("--folders-only", "leave files out of the tree")
    .action(async (search: string | undefined, flags: DocumentsFlags) => {
      const { client, societyId } = await societyContext(flags);
      const all = await getDocuments(client, societyId);
      const byId = new Map(all.map((d) => [d._id, d]));
      const section = flags.section ?? (search ? "all" : "society");
      const docs = flags.folder || section === "all" ? all : all.filter((d) => d.section === section);

      if (search) {
        const hits = docs
          .filter((d) => d.filename !== "/" && matches(search, docName(d), folderPath(d, byId), d.type, d.description))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        if (flags.json) return printJson(hits);
        if (hits.length === 0) return console.log("No matching documents.");
        console.log(
          renderTable(
            ["ID", "Name", "Type", "Folder", "Section", "Added"],
            hits.map((d) => [d._id, docName(d), d.type, folderPath(d, byId) || "/", d.section, formatDate(d.createdAt)]),
          ),
        );
        return hint(`${hits.length} matches. Download with: boappa-cli download <ID>`);
      }

      let roots = buildTree(docs);
      if (flags.folder) {
        const node = findNode(roots, flags.folder);
        if (!node) throw new Error(`No folder with ID ${flags.folder}.`);
        roots = [node];
      }
      if (flags.json) return printJson(flags.folder ? flattenTree(roots) : docs);
      if (roots.length === 0) return console.log(`No documents in the ${section} section.`);
      console.log(renderTree(roots, flags.depth ?? Infinity, !flags.foldersOnly));
      hint("Download a file or a whole folder with: boappa-cli download <ID>");
    });
}

function flattenTree(roots: DocNode[]): Document[] {
  return roots.flatMap((r) => [r.doc, ...flattenTree(r.children)]);
}

// --- download

/** Download links are pre-signed and need no token; refuse anything but Boappa's media hosts. */
export function assertMediaUrl(url: string): URL {
  const u = new URL(url);
  if (u.protocol !== "https:" || !(u.hostname === "boappa.se" || u.hostname.endsWith(".boappa.se"))) {
    throw new Error(`Refusing to download from ${u.origin}: not a boappa.se host.`);
  }
  return u;
}

/** A file name safe on Linux, macOS and Windows. */
export function safeFileName(name: string): string {
  const cleaned = name.replace(/[/\\:*?"<>|\u0000-\u001f]/g, "_").replace(/^\.+/, "_").trim();
  return cleaned.slice(0, 200) || "unnamed";
}

/** The name to save a document as: its display name, with the type as extension if it lacks one. */
export function downloadName(d: Document): string {
  const name = safeFileName(docName(d));
  const ext = (d.type ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 10);
  return ext && ext !== "folder" && !name.toLowerCase().endsWith(`.${ext.toLowerCase()}`) ? `${name}.${ext}` : name;
}

async function exists(file: string): Promise<boolean> {
  return stat(file).then(
    () => true,
    () => false,
  );
}

/** Saves a document's pre-signed link into `dir`; returns the file path. */
export async function downloadFile(d: Pick<Document, "name" | "filename" | "type" | "url">, dir: string, overwrite: boolean): Promise<string> {
  if (!d.url) throw new Error(`${docName(d as Document)} has no download link.`);
  const file = path.join(dir, downloadName(d as Document));
  if (!overwrite && (await exists(file))) return `${file} (exists, skipped)`;
  // Plain fetch: the pre-signed link must not get the Boappa token.
  const response = await fetch(assertMediaUrl(d.url), { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`Downloading ${docName(d as Document)} failed with HTTP ${response.status}.`);
  await mkdir(dir, { recursive: true });
  await writeFile(file, Buffer.from(await response.arrayBuffer()));
  return file;
}

export function downloadCommand(): Command {
  return societyCommand("download")
    .description("Download documents; a folder is downloaded with everything in it.")
    .argument("<ids...>", "document or folder IDs (from 'boappa-cli documents'; for a contract's files use 'boappa-cli contract <id> --save <dir>')", (v, prev: string[] = []) => [...prev, parseObjectId(v)])
    .option("-o, --output <dir>", "directory to save into", ".")
    .option("--overwrite", "replace files that already exist")
    .option("--dry-run", "list the files that would be saved, without downloading")
    .action(async (ids: string[], flags: DataFlags & { output: string; overwrite?: boolean; dryRun?: boolean }) => {
      const { client, societyId } = await societyContext(flags);
      // Fetch the list now: its download links expire.
      const all = await getDocuments(client, societyId);
      const roots = buildTree(all);
      const jobs: { doc: Document; dir: string }[] = [];
      for (const id of ids) {
        const node = findNode(roots, id);
        if (!node) throw new Error(`No document or folder with ID ${id} in this society.`);
        const collect = (n: DocNode, dir: string) => {
          if (!isFolder(n.doc)) return jobs.push({ doc: n.doc, dir });
          const sub = n.doc.filename === "/" ? path.join(dir, safeFileName(n.doc.section)) : path.join(dir, safeFileName(docName(n.doc)));
          for (const c of n.children) collect(c, sub);
        };
        collect(node, flags.output);
      }
      const planned = jobs.map((j) => ({ id: j.doc._id, name: docName(j.doc), file: path.join(j.dir, downloadName(j.doc)) }));
      if (flags.dryRun) {
        if (flags.json) return printJson(planned.map(({ id, name, file }) => ({ id, name, file })));
        return planned.forEach((p) => console.log(p.file));
      }
      if (jobs.length === 0) return console.log("Nothing to download: the folder is empty.");
      let failed = 0;
      const report: { id: string; file?: string; error?: string }[] = [];
      // A few at a time, to be gentle with the media host.
      for (let i = 0; i < jobs.length; i += 4) {
        const batch = jobs.slice(i, i + 4);
        const results = await Promise.allSettled(batch.map((j) => downloadFile(j.doc, j.dir, !!flags.overwrite)));
        results.forEach((r, k) => {
          const doc = batch[k]!.doc;
          if (r.status === "fulfilled") {
            report.push({ id: doc._id, file: r.value });
            if (!flags.json) console.log(r.value);
          } else {
            failed++;
            report.push({ id: doc._id, error: (r.reason as Error).message });
            if (!flags.json) console.error(styleText("red", `${docName(doc)}: ${(r.reason as Error).message}`));
          }
        });
      }
      if (flags.json) printJson(report);
      if (failed > 0) {
        console.error(styleText("red", `${failed} of ${jobs.length} downloads failed.`));
        process.exitCode = 1;
      }
    });
}
