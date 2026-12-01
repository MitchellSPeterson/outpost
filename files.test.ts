import { expect, test } from "nsh/test";
import {
  FILE_META_PREFIX,
  formatByteSize,
  isLikelyBinaryFileName,
  MAX_FILE_PREVIEW_BYTES,
  parseDirectoryListing,
  parseRemoteFileContent,
} from "./src/files/parser";
import {
  buildListDirCommand,
  buildReadFileCommand,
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
