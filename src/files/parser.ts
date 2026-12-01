import type { FileTreeEntry } from "./types";

export const FILE_META_PREFIX = "___OUTPOST_FILE_META___:";
export const MAX_FILE_PREVIEW_BYTES = 262144;

const BINARY_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "ico",
  "bmp",
  "tiff",
  "pdf",
  "zip",
  "tar",
  "gz",
  "tgz",
  "bz2",
  "xz",
  "7z",
  "rar",
  "exe",
  "dll",
  "so",
  "dylib",
  "bin",
  "wasm",
  "pyc",
  "class",
  "jar",
  "o",
  "a",
  "lib",
  "woff",
  "woff2",
  "ttf",
  "otf",
  "eot",
  "mp3",
  "mp4",
  "wav",
  "mov",
  "avi",
  "mkv",
  "sqlite",
  "db",
]);

/** Checks whether a filename extension commonly denotes a non-text binary file. */
export function isLikelyBinaryFileName(name: string): boolean {
  const clean = name.trim().toLowerCase();
  const dot = clean.lastIndexOf(".");
  if (dot <= 0 || dot === clean.length - 1) return false;
  return BINARY_EXTENSIONS.has(clean.slice(dot + 1));
}

function compareEntries(a: FileTreeEntry, b: FileTreeEntry): number {
  if (a.kind !== b.kind) {
    return a.kind === "dir" ? -1 : 1;
  }
  const aLower = a.name.toLowerCase();
  const bLower = b.name.toLowerCase();
  if (aLower < bLower) return -1;
  if (aLower > bLower) return 1;
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

/** Parses `d\t<name>` / `f\t<name>` lines from a remote directory listing into sorted entries. */
export function parseDirectoryListing(
  stdout: string,
  parentRelDir: string,
): FileTreeEntry[] {
  const seen = new Set<string>();
  const entries: FileTreeEntry[] = [];
  const cleanParent = parentRelDir.replace(/\/+$/, "");

  for (const rawLine of stdout.split(/\r?\n/)) {
    if (!rawLine) continue;
    const tabIdx = rawLine.indexOf("\t");
    if (tabIdx !== 1) continue;
    const tag = rawLine[0];
    if (tag !== "d" && tag !== "f") continue;
    const name = rawLine.slice(2).trim();
    if (!name || name === "." || name === ".." || name.includes("/")) continue;
    if (seen.has(name)) continue;
    seen.add(name);

    const path = cleanParent ? `${cleanParent}/${name}` : name;
    entries.push({
      name,
      path,
      kind: tag === "d" ? "dir" : "file",
      hidden: name.startsWith("."),
    });
  }

  entries.sort(compareEntries);
  return entries;
}

function detectBinaryContent(body: string, fileName: string): boolean {
  if (body.includes("\0")) return true;
  if (isLikelyBinaryFileName(fileName) && body.length > 0) return true;
  if (!body) return false;

  let replacementCount = 0;
  const sampleLen = Math.min(body.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    if (body.charCodeAt(i) === 0xfffd) {
      replacementCount++;
    }
  }
  return replacementCount > 4 && replacementCount / sampleLen > 0.05;
}

/** Parses `___OUTPOST_FILE_META___:<bytes>\n<content>` output returned by remote file reads. */
export function parseRemoteFileContent(
  stdout: string,
  fileName: string,
): { content: string; sizeBytes: number; truncated: boolean; binary: boolean } {
  let body = stdout;
  let sizeBytes = stdout.length;

  const firstNewline = stdout.indexOf("\n");
  const firstLine = (firstNewline === -1 ? stdout : stdout.slice(0, firstNewline)).replace(/\r$/, "");
  if (firstLine.startsWith(FILE_META_PREFIX)) {
    const rawSize = firstLine.slice(FILE_META_PREFIX.length).trim();
    const parsedSize = Number(rawSize);
    body = firstNewline === -1 ? "" : stdout.slice(firstNewline + 1);
    sizeBytes = Number.isFinite(parsedSize) && parsedSize >= 0 ? parsedSize : body.length;
  }

  const binary = detectBinaryContent(body, fileName);
  const truncated = sizeBytes > MAX_FILE_PREVIEW_BYTES;
  return {
    content: binary ? "" : body,
    sizeBytes,
    truncated,
    binary,
  };
}

/** Formats byte counts compactly for UI badges. */
export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
