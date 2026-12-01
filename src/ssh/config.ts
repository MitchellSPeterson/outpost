import fs from "fs/promises";
import os from "os";
import path from "path";

export interface DiscoveredHost {
  alias: string;
  hostName?: string | null;
  user?: string | null;
  port?: number | null;
  identityFile?: string | null;
}

interface PendingBlock {
  aliases: string[];
  hostName: string | null;
  user: string | null;
  port: number | null;
  identityFile: string | null;
}

function stripComment(line: string): string {
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === "#" && !inQuotes) {
      return line.slice(0, i);
    }
  }
  return line;
}

function splitDirective(line: string): [string, string] | null {
  const trimmed = stripComment(line).trim();
  if (!trimmed) return null;

  const eqIdx = trimmed.indexOf("=");
  if (eqIdx !== -1) {
    const before = trimmed.slice(0, eqIdx).trim();
    if (before && !/\s/.test(before)) {
      return [before, trimmed.slice(eqIdx + 1).trim()];
    }
  }

  const wsMatch = /\s+/.exec(trimmed);
  if (!wsMatch) return null;
  const key = trimmed.slice(0, wsMatch.index).trim();
  const value = trimmed.slice(wsMatch.index + wsMatch[0].length).trim();
  if (!key || !value) return null;
  return [key, value];
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function isConcreteAlias(alias: string): boolean {
  return Boolean(
    alias && !alias.includes("*") && !alias.includes("?") && !alias.startsWith("!"),
  );
}

function flushBlock(
  block: PendingBlock,
  out: DiscoveredHost[],
  seen: Set<string>,
) {
  for (const alias of block.aliases) {
    if (!isConcreteAlias(alias) || seen.has(alias)) continue;
    seen.add(alias);
    out.push({
      alias,
      hostName: block.hostName,
      user: block.user,
      port: block.port,
      identityFile: block.identityFile,
    });
  }
  block.aliases = [];
  block.hostName = null;
  block.user = null;
  block.port = null;
  block.identityFile = null;
}

/** Parses OpenSSH config text into concrete host entries, ignoring wildcard blocks. */
export function parseSshConfigText(content: string): DiscoveredHost[] {
  const out: DiscoveredHost[] = [];
  const seen = new Set<string>();
  const current: PendingBlock = {
    aliases: [],
    hostName: null,
    user: null,
    port: null,
    identityFile: null,
  };
  let inMatchBlock = false;

  for (const rawLine of content.split(/\r?\n/)) {
    const parsed = splitDirective(rawLine);
    if (!parsed) continue;
    const [key, value] = parsed;
    const keyLower = key.toLowerCase();

    if (keyLower === "host") {
      flushBlock(current, out, seen);
      inMatchBlock = false;
      current.aliases = value
        .split(/\s+/)
        .map(unquote)
        .filter((s) => s.length > 0);
      continue;
    }

    if (keyLower === "match") {
      flushBlock(current, out, seen);
      inMatchBlock = true;
      continue;
    }

    if (inMatchBlock || current.aliases.length === 0) {
      continue;
    }

    if (keyLower === "hostname" && current.hostName === null) {
      current.hostName = unquote(value);
    } else if (keyLower === "user" && current.user === null) {
      current.user = unquote(value);
    } else if (keyLower === "port" && current.port === null) {
      const port = Number(unquote(value));
      if (Number.isInteger(port) && port >= 1 && port <= 65535) {
        current.port = port;
      }
    } else if (keyLower === "identityfile" && current.identityFile === null) {
      current.identityFile = unquote(value);
    }
  }

  flushBlock(current, out, seen);
  return out;
}

/** Reads `~/.ssh/config` via `fs/promises` + `os.homedir()`, returning `[]` if absent. */
export async function readLocalSshConfig(): Promise<DiscoveredHost[]> {
  const candidates: string[] = [];
  try {
    const home = os.homedir();
    if (home) {
      candidates.push(path.join(home, ".ssh", "config"));
    }
  } catch {
    // Fall back to capability placeholder if os.homedir() is unavailable.
  }
  candidates.push("${homeDir}/.ssh/config");

  for (const candidate of candidates) {
    try {
      const content = await fs.readFile(candidate, "utf8");
      if (typeof content === "string") {
        return parseSshConfigText(content);
      }
    } catch {
      // Missing file or denied root: try next candidate or return empty list.
    }
  }
  return [];
}
