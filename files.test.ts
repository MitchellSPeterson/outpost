import { expect, test } from "nsh/test";
import {
  FILE_META_PREFIX,
  formatByteSize,
  isLikelyBinaryFileName,
  MAX_FILE_PREVIEW_BYTES,
  parseDirectoryListing,
  parseFileTreeListing,
  parseRemoteFileContent,
  TREE_DEPTH_PREFIX,
} from "./src/files/parser";
import {
  buildListDirCommand,
  buildReadFileCommand,
  buildTreePreloadCommand,
  joinRemoteFolder,
  validateRelativePath,
} from "./src/files/remote";

test("parseDirectoryListing sorts directories before files and builds relative paths", () => {
  const stdout = [
    "d\t.",
    "d\t..",
    "f\tREADME.md",
    "d\tsrc",
    "d\t.git",
    "f\tpackage.json",
    "f\t.env",
    "d\tdocs",
  ].join("\n");

  const rootEntries = parseDirectoryListing(stdout, "");
  expect(rootEntries.map((e) => `${e.kind}:${e.name}:${e.hidden}`)).toEqual([
    "dir:.git:true",
    "dir:docs:false",
    "dir:src:false",
    "file:.env:true",
    "file:package.json:false",
    "file:README.md:false",
  ]);
  expect(rootEntries[2].path).toBe("src");

  const nested = parseDirectoryListing("d\tcomponents\nf\tindex.ts\n", "src");
  expect(nested.map((e) => e.path)).toEqual(["src/components", "src/index.ts"]);
});

test("parseRemoteFileContent extracts metadata, handles truncation, and detects binary content", () => {
  const small = parseRemoteFileContent(
    `${FILE_META_PREFIX}42\nexport const hello = "world";\n`,
    "index.ts",
  );
  expect(small.sizeBytes).toBe(42);
  expect(small.truncated).toBe(false);
  expect(small.binary).toBe(false);
  expect(small.content).toBe('export const hello = "world";\n');

  const large = parseRemoteFileContent(
    `${FILE_META_PREFIX}${MAX_FILE_PREVIEW_BYTES + 128}\npartial body`,
    "bundle.js",
  );
  expect(large.truncated).toBe(true);
  expect(large.binary).toBe(false);

  const nulBinary = parseRemoteFileContent(
    `${FILE_META_PREFIX}10\nabc\0def`,
    "data.txt",
  );
  expect(nulBinary.binary).toBe(true);
  expect(nulBinary.content).toBe("");

  const pngBinary = parseRemoteFileContent(
    `${FILE_META_PREFIX}64\nPNGDATA`,
    "logo.png",
  );
  expect(pngBinary.binary).toBe(true);
  expect(isLikelyBinaryFileName("archive.tar.gz")).toBe(true);
  expect(isLikelyBinaryFileName("App.tsx")).toBe(false);

  expect(formatByteSize(512)).toBe("512 B");
  expect(formatByteSize(2048)).toBe("2.0 KB");
  expect(formatByteSize(1572864)).toBe("1.5 MB");
});

test("validateRelativePath and joinRemoteFolder reject unsafe traversal and format OS paths", () => {
  expect(validateRelativePath("src\\components/Button.tsx")).toBe("src/components/Button.tsx");
  expect(validateRelativePath("", true)).toBe("");

  for (const bad of ["../etc/passwd", "src/../secret", "/etc/passwd", "C:\\Windows", "a/\0b"]) {
    expect(() => validateRelativePath(bad)).toThrow();
  }

  expect(joinRemoteFolder("/srv/api/", "src/git", "posix")).toBe("/srv/api/src/git");
  expect(joinRemoteFolder("C:\\work\\repo\\", "src/git", "powershell")).toBe(
    "C:\\work\\repo\\src\\git",
  );

  const posixList = buildListDirCommand("~/work app", "src", "posix");
  expect(posixList).toContain("cd ~/'work app/src'");

  const psRead = buildReadFileCommand("C:\\work\\repo", "src/App.tsx", "powershell");
  expect(psRead).toContain("powershell -NoProfile -Command");
  expect(psRead).toContain("src\\App.tsx");

  const cmdRead = buildReadFileCommand("C:\\work\\repo", "src/App.tsx", "cmd");
  expect(cmdRead).toContain("cmd /c");
  expect(cmdRead).toContain("src\\App.tsx");
});

test("parseFileTreeListing populates multi-level directories, caches empty non-pruned subdirs, and leaves pruned/max-depth lazy", () => {
  const stdout = [
    `${TREE_DEPTH_PREFIX}3`,
    "d\t.git",
    "d\tnode_modules",
    "d\tempty-dir",
    "d\tsrc",
    "d\tsrc/nested",
    "d\tsrc/nested/deep-at-max",
    "f\tsrc/nested/index.ts",
    "f\tREADME.md",
  ].join("\n");

  const tree = parseFileTreeListing(stdout, 3);
  expect(tree[""].entries.map((e) => e.name)).toEqual([
    ".git",
    "empty-dir",
    "node_modules",
    "src",
    "README.md",
  ]);
  expect(tree["src"].entries.map((e) => e.path)).toEqual(["src/nested"]);
  expect(tree["src/nested"].entries.map((e) => e.path)).toEqual([
    "src/nested/deep-at-max",
    "src/nested/index.ts",
  ]);
  // Empty non-pruned dir at depth < maxDepth is cached as empty cleanly.
  expect(tree["empty-dir"].entries).toEqual([]);
  // Pruned dirs & maxDepth boundary stay uncached for on-demand lazy load.
  expect(tree[".git"]).toBe(undefined);
  expect(tree["node_modules"]).toBe(undefined);
  expect(tree["src/nested/deep-at-max"]).toBe(undefined);

  // Legacy depth-1 listing without TREE_DEPTH_PREFIX leaves subdirs uncached.
  const shallow = parseFileTreeListing("d\tsrc\nf\tpackage.json\n");
  expect(shallow[""].entries.length).toBe(2);
  expect(shallow["src"]).toBe(undefined);
});

test("buildTreePreloadCommand targets POSIX find, PowerShell walker, and cmd fallback", () => {
  const posix = buildTreePreloadCommand("/srv/api", "posix", 4);
  expect(posix).toContain(TREE_DEPTH_PREFIX);
  expect(posix).toContain("-maxdepth 4");
  expect(posix).toContain("node_modules");

  const ps = buildTreePreloadCommand("C:\\work\\repo", "powershell", 4);
  expect(ps).toContain("powershell -NoProfile -Command");
  expect(ps).toContain(TREE_DEPTH_PREFIX);

  const cmd = buildTreePreloadCommand("C:\\work\\repo", "cmd", 4);
  expect(cmd).toContain("cmd /c");
});
