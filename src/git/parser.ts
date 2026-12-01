import type {
  DiffLine,
  GitBranch,
  GitCommit,
  GitFileChange,
  GitOperationState,
  GitSnapshot,
  GitStash,
} from "./types";

export const GIT_MARKER = "___OUTPOST_GIT_SECTION___";

const MAX_DIFF_LINES = 2500;

function splitSections(stdout: string): Record<string, string[]> {
  const sections: Record<string, string[]> = {};
  let current: string | null = null;

  for (const rawLine of stdout.split(/\r?\n/)) {
    if (rawLine.startsWith(`${GIT_MARKER}:`)) {
      current = rawLine.slice(GIT_MARKER.length + 1).trim();
      if (!sections[current]) sections[current] = [];
      continue;
    }
    if (current) {
      sections[current].push(rawLine);
    }
  }
  return sections;
}

function emptySnapshot(isRepo: boolean, repoRoot: string | null): GitSnapshot {
  return {
    isRepo,
    repoRoot,
    branch: "",
    detached: false,
    headSha: null,
    upstream: null,
    ahead: 0,
    behind: 0,
    operation: "none",
    files: [],
    branches: [],
    commits: [],
    stashes: [],
  };
}

/** Splits `n` whitespace-separated fields and preserves the remainder (e.g. paths with spaces). */
function splitNFields(line: string, count: number): { fields: string[]; tail: string } | null {
  const fields: string[] = [];
  let idx = 0;

  while (fields.length < count && idx < line.length) {
    while (idx < line.length && line[idx] === " ") idx++;
    if (idx >= line.length) break;
    const start = idx;
    while (idx < line.length && line[idx] !== " ") idx++;
    fields.push(line.slice(start, idx));
  }

  if (fields.length < count) return null;
  while (idx < line.length && line[idx] === " ") idx++;
  return { fields, tail: line.slice(idx) };
}

function parseStatusLines(lines: readonly string[]): {
  branch: string;
  detached: boolean;
  headSha: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  files: GitFileChange[];
} {
  let branch = "HEAD";
  let detached = false;
  let headSha: string | null = null;
  let upstream: string | null = null;
  let ahead = 0;
  let behind = 0;
  const files: GitFileChange[] = [];

  for (const line of lines) {
    if (!line) continue;

    if (line.startsWith("# branch.oid ")) {
      const oid = line.slice("# branch.oid ".length).trim();
      headSha = oid === "(initial)" || !oid ? null : oid;
      continue;
    }

    if (line.startsWith("# branch.head ")) {
      const head = line.slice("# branch.head ".length).trim();
      if (head === "(detached)") {
        detached = true;
        branch = headSha ? headSha.slice(0, 7) : "HEAD (detached)";
      } else {
        detached = false;
        branch = head || "HEAD";
      }
      continue;
    }

    if (line.startsWith("# branch.upstream ")) {
      upstream = line.slice("# branch.upstream ".length).trim() || null;
      continue;
    }

    if (line.startsWith("# branch.ab ")) {
      const match = /\+(\d+)\s+-(\d+)/.exec(line);
      if (match) {
        ahead = Number(match[1]) || 0;
        behind = Number(match[2]) || 0;
      }
      continue;
    }

    if (line.startsWith("1 ")) {
      const parsed = splitNFields(line, 8);
      if (!parsed || !parsed.tail) continue;
      const xy = parsed.fields[1] ?? "..";
      const indexStatus = xy[0] ?? ".";
      const worktreeStatus = xy[1] ?? ".";
      files.push({
        path: parsed.tail,
        indexStatus,
        worktreeStatus,
        staged: indexStatus !== ".",
        unstaged: worktreeStatus !== ".",
        untracked: false,
        conflicted: false,
      });
      continue;
    }

    if (line.startsWith("2 ")) {
      const parsed = splitNFields(line, 9);
      if (!parsed || !parsed.tail) continue;
      const xy = parsed.fields[1] ?? "..";
      const indexStatus = xy[0] ?? ".";
      const worktreeStatus = xy[1] ?? ".";
      const tabIdx = parsed.tail.indexOf("\t");
      const filePath = tabIdx === -1 ? parsed.tail : parsed.tail.slice(0, tabIdx);
      const origPath = tabIdx === -1 ? undefined : parsed.tail.slice(tabIdx + 1);
      files.push({
        path: filePath,
        origPath,
        indexStatus,
        worktreeStatus,
        staged: indexStatus !== ".",
        unstaged: worktreeStatus !== ".",
        untracked: false,
        conflicted: false,
      });
      continue;
    }

    if (line.startsWith("u ")) {
      const parsed = splitNFields(line, 10);
      if (!parsed || !parsed.tail) continue;
      const xy = parsed.fields[1] ?? "UU";
      const indexStatus = xy[0] ?? "U";
      const worktreeStatus = xy[1] ?? "U";
      files.push({
        path: parsed.tail,
        indexStatus,
        worktreeStatus,
        staged: indexStatus !== ".",
        unstaged: worktreeStatus !== ".",
        untracked: false,
        conflicted: true,
      });
      continue;
    }

    if (line.startsWith("? ")) {
      const filePath = line.slice(2);
      if (!filePath) continue;
      files.push({
        path: filePath,
        indexStatus: "?",
        worktreeStatus: "?",
        staged: false,
        unstaged: false,
        untracked: true,
        conflicted: false,
      });
    }
  }

  return { branch, detached, headSha, upstream, ahead, behind, files };
}

function parseOperationState(lines: readonly string[]): GitOperationState {
  const raw = lines.find((l) => l.trim().length > 0)?.trim().toLowerCase();
  if (raw === "merge" || raw === "rebase" || raw === "cherry-pick" || raw === "revert") {
    return raw;
  }
  return "none";
}

function splitUpTo(line: string, delimiter: string, maxParts: number): string[] {
  const parts: string[] = [];
  let remaining = line;
  for (let i = 0; i < maxParts - 1; i++) {
    const idx = remaining.indexOf(delimiter);
    if (idx === -1) break;
    parts.push(remaining.slice(0, idx));
    remaining = remaining.slice(idx + delimiter.length);
  }
  parts.push(remaining);
  return parts;
}

function parseBranches(lines: readonly string[]): GitBranch[] {
  const branches: GitBranch[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const sep = line.includes("\x1f") ? "\x1f" : "|";
    const parts = splitUpTo(line, sep, 7);
    if (parts.length < 3) continue;

    const headMarker = parts[0]?.trim() ?? "";
    const name = parts[1]?.trim() ?? "";
    const fullRef = parts[2]?.trim() ?? "";
    const upstream = parts[3]?.trim() || undefined;
    const track = parts[4]?.trim().replace(/^\[|\]$/g, "") || undefined;
    const sha = parts[5]?.trim() ?? "";
    const subject = parts[6]?.trim() ?? "";

    if (!name || !fullRef) continue;
    if (fullRef.startsWith("refs/remotes/") && (name === "HEAD" || name.endsWith("/HEAD"))) {
      continue;
    }

    branches.push({
      name,
      fullRef,
      current: headMarker === "*",
      remote: fullRef.startsWith("refs/remotes/"),
      upstream,
      track,
      sha,
      subject,
    });
  }
  return branches;
}

function parseCommits(lines: readonly string[]): GitCommit[] {
  const commits: GitCommit[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const parts = splitUpTo(line, "\x1f", 6);
    if (parts.length < 6) continue;
    const sha = parts[0]?.trim() ?? "";
    const shortSha = parts[1]?.trim() || sha.slice(0, 7);
    const author = parts[2]?.trim() ?? "";
    const relativeDate = parts[3]?.trim() ?? "";
    const rawRefs = parts[4]?.trim() ?? "";
    const subject = parts[5] ?? "";
    if (!sha) continue;

    const refs = rawRefs
      ? rawRefs
          .split(",")
          .map((r) => r.trim())
          .filter(Boolean)
      : [];

    commits.push({ sha, shortSha, author, relativeDate, refs, subject });
  }
  return commits;
}

function parseStashes(lines: readonly string[]): GitStash[] {
  const stashes: GitStash[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const parts = splitUpTo(line, "\x1f", 3);
    if (parts.length < 3) continue;
    const ref = parts[0]?.trim() ?? "";
    const relativeDate = parts[1]?.trim() ?? "";
    const message = parts[2] ?? "";
    if (!ref) continue;
    stashes.push({ ref, relativeDate, message });
  }
  return stashes;
}

/** Parses sectioned remote `git` snapshot output into a structured `GitSnapshot`. */
export function parseGitSnapshot(stdout: string): GitSnapshot {
  const sections = splitSections(stdout);
  const toplevel = sections.TOPLEVEL?.find((l) => l.trim().length > 0)?.trim() ?? "";
  if (!toplevel) {
    return emptySnapshot(false, null);
  }

  const status = parseStatusLines(sections.STATUS ?? []);
  return {
    isRepo: true,
    repoRoot: toplevel,
    branch: status.branch,
    detached: status.detached,
    headSha: status.headSha,
    upstream: status.upstream,
    ahead: status.ahead,
    behind: status.behind,
    operation: parseOperationState(sections.STATE ?? []),
    files: status.files,
    branches: parseBranches(sections.BRANCHES ?? []),
    commits: parseCommits(sections.LOG ?? []),
    stashes: parseStashes(sections.STASH ?? []),
  };
}

/** Parses unified diff output into typed lines with old/new line numbers. */
export function parseUnifiedDiff(raw: string): DiffLine[] {
  if (!raw.trim()) return [];
  const lines: DiffLine[] = [];
  let oldLine = 0;
  let newLine = 0;
  let inHunk = false;

  const rawLines = raw.split(/\r?\n/);
  const limit = Math.min(rawLines.length, MAX_DIFF_LINES);

  for (let i = 0; i < limit; i++) {
    const text = rawLines[i];
    if (i === rawLines.length - 1 && text === "") break;

    if (text.startsWith("@@ ")) {
      const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);
      if (match) {
        oldLine = Number(match[1]) || 0;
        newLine = Number(match[2]) || 0;
      }
      inHunk = true;
      lines.push({ kind: "hunk", text });
      continue;
    }

    if (
      text.startsWith("diff --git ") ||
      text.startsWith("index ") ||
      text.startsWith("--- ") ||
      text.startsWith("+++ ") ||
      text.startsWith("new file mode") ||
      text.startsWith("deleted file mode") ||
      text.startsWith("rename from") ||
      text.startsWith("rename to") ||
      text.startsWith("Binary files")
    ) {
      inHunk = false;
      lines.push({ kind: "meta", text });
      continue;
    }

    if (!inHunk) {
      lines.push({ kind: "meta", text });
      continue;
    }

    if (text.startsWith("+")) {
      lines.push({ kind: "add", text, newLine });
      newLine++;
    } else if (text.startsWith("-")) {
      lines.push({ kind: "del", text, oldLine });
      oldLine++;
    } else if (text.startsWith("\\")) {
      lines.push({ kind: "meta", text });
    } else {
      lines.push({ kind: "context", text, oldLine, newLine });
      oldLine++;
      newLine++;
    }
  }

  if (rawLines.length > MAX_DIFF_LINES) {
    lines.push({
      kind: "meta",
      text: `... diff truncated (${rawLines.length - MAX_DIFF_LINES} more lines)`,
    });
  }

  return lines;
}
