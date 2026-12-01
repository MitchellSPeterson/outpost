import { expect, test } from "nsh/test";
import { GIT_MARKER, parseGitSnapshot, parseUnifiedDiff } from "./src/git/parser";
import {
  buildCommitArgs,
  buildGitInvocation,
  buildRemoteGitShellCommand,
  validateGitRef,
  validateStashRef,
} from "./src/git/remote";
import { buildSshExecArgs } from "./src/ssh/args";

test("parseGitSnapshot parses branch metadata, porcelain v2 changes, renames, conflicts, branches, log, and stashes", () => {
  const stdout = [
    `${GIT_MARKER}:TOPLEVEL`,
    "/srv/api",
    `${GIT_MARKER}:STATUS`,
    "# branch.oid 1234567890abcdef1234567890abcdef12345678",
    "# branch.head feat/git-ui",
    "# branch.upstream origin/feat/git-ui",
    "# branch.ab +2 -1",
    "1 M. N... 100644 100644 100644 aaaa bbbb src/staged.ts",
    "1 .M N... 100644 100644 100644 aaaa bbbb src/folder with spaces/app.ts",
    "2 R. N... 100644 100644 100644 aaaa bbbb R100 src/new name.ts\tsrc/old name.ts",
    "u UU N... 100644 100644 100644 100644 aaaa bbbb cccc src/conflict.ts",
    "? untracked.log",
    `${GIT_MARKER}:STATE`,
    "merge",
    `${GIT_MARKER}:BRANCHES`,
    "*|feat/git-ui|refs/heads/feat/git-ui|origin/feat/git-ui|[ahead 2, behind 1]|1234567|feat: git sidebar",
    " |main|refs/heads/main|origin/main||0001112|chore | pipe in subject",
    " |origin/HEAD|refs/remotes/origin/HEAD||||0001112|symbolic ref skipped",
    " |origin/main|refs/remotes/origin/main||||0001112|chore | pipe in subject",
    `${GIT_MARKER}:LOG`,
    "1234567890abcdef\x1f1234567\x1fMitchell\x1f5 minutes ago\x1fHEAD -> feat/git-ui, origin/feat/git-ui\x1ffeat: git sidebar",
    "0001112223334445\x1f0001112\x1fAlice\x1f2 hours ago\x1f\x1fInitial commit",
    `${GIT_MARKER}:STASH`,
    "stash@{0}\x1f10 minutes ago\x1fWIP on feat/git-ui: savepoint",
  ].join("\n");

  const snap = parseGitSnapshot(stdout);
  expect(snap.isRepo).toBe(true);
  expect(snap.repoRoot).toBe("/srv/api");
  expect(snap.branch).toBe("feat/git-ui");
  expect(snap.detached).toBe(false);
  expect(snap.upstream).toBe("origin/feat/git-ui");
  expect(snap.ahead).toBe(2);
  expect(snap.behind).toBe(1);
  expect(snap.operation).toBe("merge");

  expect(snap.files.length).toBe(5);
  expect(snap.files[0]).toEqual({
    path: "src/staged.ts",
    indexStatus: "M",
    worktreeStatus: ".",
    staged: true,
    unstaged: false,
    untracked: false,
    conflicted: false,
  });
  expect(snap.files[1].path).toBe("src/folder with spaces/app.ts");
  expect(snap.files[1].unstaged).toBe(true);
  expect(snap.files[2].path).toBe("src/new name.ts");
  expect(snap.files[2].origPath).toBe("src/old name.ts");
  expect(snap.files[2].staged).toBe(true);
  expect(snap.files[3].conflicted).toBe(true);
  expect(snap.files[4].untracked).toBe(true);

  expect(snap.branches.length).toBe(3);
  expect(snap.branches[0].current).toBe(true);
  expect(snap.branches[0].track).toBe("ahead 2, behind 1");
  expect(snap.branches[1].subject).toBe("chore | pipe in subject");
  expect(snap.branches[2].remote).toBe(true);
  expect(snap.branches[2].name).toBe("origin/main");

  expect(snap.commits.length).toBe(2);
  expect(snap.commits[0].refs).toEqual(["HEAD -> feat/git-ui", "origin/feat/git-ui"]);
  expect(snap.stashes.length).toBe(1);
  expect(snap.stashes[0].ref).toBe("stash@{0}");
});

test("parseGitSnapshot handles non-repos and detached HEAD", () => {
  const nonRepo = parseGitSnapshot(`${GIT_MARKER}:TOPLEVEL\n`);
  expect(nonRepo.isRepo).toBe(false);
  expect(nonRepo.repoRoot).toBe(null);

  const empty = parseGitSnapshot("");
  expect(empty.isRepo).toBe(false);

  const detached = parseGitSnapshot(
    [
      `${GIT_MARKER}:TOPLEVEL`,
      "/srv/api",
      `${GIT_MARKER}:STATUS`,
      "# branch.oid deadbeefcafebabe",
      "# branch.head (detached)",
    ].join("\n"),
  );
  expect(detached.isRepo).toBe(true);
  expect(detached.detached).toBe(true);
  expect(detached.branch).toBe("deadbee");
});

test("parseUnifiedDiff tracks hunk line numbers and classifies diff lines", () => {
  const diff = [
    "diff --git a/src/app.ts b/src/app.ts",
    "index 1111111..2222222 100644",
    "--- a/src/app.ts",
    "+++ b/src/app.ts",
    "@@ -10,3 +10,3 @@ export function run() {",
    " const unchanged = true;",
    "-const oldVal = 1;",
    "+const newVal = 2;",
  ].join("\n");

  const lines = parseUnifiedDiff(diff);
  expect(lines.length).toBe(8);
  expect(lines[0].kind).toBe("meta");
  expect(lines[4].kind).toBe("hunk");
  expect(lines[5]).toEqual({
    kind: "context",
    text: " const unchanged = true;",
    oldLine: 10,
    newLine: 10,
  });
  expect(lines[6]).toEqual({
    kind: "del",
    text: "-const oldVal = 1;",
    oldLine: 11,
  });
  expect(lines[7]).toEqual({
    kind: "add",
    text: "+const newVal = 2;",
    newLine: 11,
  });
});

test("buildSshExecArgs sets non-interactive BatchMode flags and validates inputs", () => {
  const args = buildSshExecArgs(
    {
      host: "deploy@10.20.4.18",
      port: 2222,
      identityFile: "~/.ssh/id_work",
    },
    "git status",
  );
  expect(args).toEqual([
    "-T",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=10",
    "-p",
    "2222",
    "-i",
    "~/.ssh/id_work",
    "--",
    "deploy@10.20.4.18",
    "git status",
  ]);
  expect(() => buildSshExecArgs({ host: "-oBad" }, "git status")).toThrow();
  expect(() => buildSshExecArgs({ host: "good-host" }, "  ")).toThrow();
});

test("remote git shell quoting and validation guard against unsafe refs and handle multiline commits", () => {
  expect(buildRemoteGitShellCommand("~/repo one", "posix", "git status")).toBe(
    "cd ~/'repo one' && git status",
  );
  expect(buildRemoteGitShellCommand("C:\\work\\don't", "powershell", "git status")).toBe(
    "powershell -NoProfile -Command \"Set-Location -LiteralPath 'C:\\work\\don''t'; git status\"",
  );
  expect(buildGitInvocation("posix", ["add", "--", "a'b.ts"])).toBe(
    "git -c core.quotePath=false 'add' '--' 'a'\"'\"'b.ts'",
  );

  expect(buildCommitArgs("feat: title\n\nBody line", { amend: true })).toEqual([
    "commit",
    "--amend",
    "-m",
    "feat: title",
    "-m",
    "Body line",
  ]);
  expect(() => buildCommitArgs("   ")).toThrow();

  expect(validateGitRef("feat/git-ui_1.0")).toBe("feat/git-ui_1.0");
  expect(() => validateGitRef("-flag")).toThrow();
  expect(() => validateGitRef("a..b")).toThrow();
  expect(() => validateGitRef("bad;cmd")).toThrow();

  expect(validateStashRef("stash@{2}")).toBe("stash@{2}");
  expect(() => validateStashRef("stash@{bad}")).toThrow();
});
