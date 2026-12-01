import { expect, open, test } from "nsh/test";

interface SpawnCall {
  command: string;
  args: string[];
  options: unknown;
}

interface RunCall {
  command: string;
  args: string[];
}

function createTestModules(
  spawnCalls: SpawnCall[],
  options?: {
    locked?: boolean;
    sidecarMachines?: unknown[];
    sshConfigText?: string;
    runCalls?: RunCall[];
    onRun?: (command: string, args: string[]) => {
      code: number;
      signal: null;
      stdout: string;
      stderr: string;
    };
  },
) {
  const locked = Boolean(options?.locked);
  const sidecarJson = locked
    ? JSON.stringify({
        locked: true,
        machines: options?.sidecarMachines ?? [
          {
            id: "locked-box",
            name: "locked-prod-01",
            host: "locked-prod-01.corp",
            remoteShell: "posix",
            description: "Managed by IT",
            savedFolders: [
              {
                id: "locked-f1",
                label: "Service Logs",
                path: "/var/log/service",
                pinned: true,
              },
            ],
          },
        ],
      })
    : null;

  const sshConfig =
    options?.sshConfigText ??
    `Host bastion-eu
  HostName 10.90.1.5

Host deploy-east
  HostName 10.90.2.8
  User deploy
  Port 2222
  IdentityFile ~/.ssh/id_work
`;

  return {
    os: {
      platform: "windows",
      arch: "x86_64",
      homedir: () => "C:\\Users\\mitchell",
    },
    "fs/promises": {
      readFile: async (filePath: string) => {
        if (filePath.includes("machines.json")) {
          if (sidecarJson && filePath.includes("${pluginDir}")) {
            return sidecarJson;
          }
          const err = new Error(`ENOENT: ${filePath}`) as Error & { code: string };
          err.code = "ENOENT";
          throw err;
        }
        if (filePath.includes(".ssh") && filePath.includes("config")) {
          return sshConfig;
        }
        const err = new Error(`ENOENT: ${filePath}`) as Error & { code: string };
        err.code = "ENOENT";
        throw err;
      },
      writeFile: async () => {},
    },
    process: {
      platform: "windows",
      arch: "x86_64",
      run: async (command: string, args: string[] = []) => {
        options?.runCalls?.push({ command, args });
        if (options?.onRun) {
          return options.onRun(command, args);
        }
        return { code: 0, signal: null, stdout: "", stderr: "OpenSSH_for_Windows" };
      },
      spawn: (command: string, args: string[] = [], spawnOpts?: unknown) => {
        spawnCalls.push({ command, args, options: spawnOpts });
        return { pid: spawnCalls.length };
      },
    },
  };
}

function openOutpost(
  spawnCalls: SpawnCall[],
  options?: Parameters<typeof createTestModules>[1],
  width = 1280,
) {
  return open("./App.tsx", {
    platform: "windows",
    width,
    height: 820,
    host: { params: { outpostDisableSshPool: true } },
    modules: createTestModules(spawnCalls, options),
  });
}

test("connects to pre-defined machine without user and with inline username@host", async () => {
  const calls: SpawnCall[] = [];
  const app = await openOutpost(calls);

  await app.waitFor("text:dev-linux-01");
  expect(app.texts()).toContain("dev-linux-01.internal · default user");
  expect(app.texts()).toContain("deploy@10.20.4.18");

  // Launch SSH on machine with NO user defined (omits user@)
  await app.press("id:machine-home-ssh-dev-linux-01");
  await app.waitFor("text:Connected");
  expect(calls.length).toBe(1);
  expect(calls[0].command).toBe("ssh");
  expect(calls[0].args).toContain("dev-linux-01.internal");
  expect(calls[0].args.join(" ")).not.toContain("@dev-linux-01.internal");

  // Launch SSH on machine using inline username@host
  await app.press("id:machine-home-ssh-build-box-02");
  await app.waitUntil(() => calls.length === 2);
  expect(calls[1].args).toContain("deploy@10.20.4.18");
  expect(calls[1].args).toContain("-p");
  expect(calls[1].args).toContain("2222");
});

test("adds, launches, and deletes saved folders per machine", async () => {
  const calls: SpawnCall[] = [];
  const app = await openOutpost(calls);
  app.onDialog(() => "Delete");

  await app.waitFor("text:dev-linux-01");
  await app.press("id:machine-add-folder-dev-linux-01");
  await app.waitFor("text:Save folder for SSH");

  await app.type("id:folder-label-input", "Billing Worker");
  await app.type("id:folder-path-input", "/srv/billing");
  await app.press("id:folder-save-btn");

  await app.waitFor("text:Billing Worker");
  await app.press("text:Billing Worker");

  await app.waitUntil(() => calls.length === 1);
  expect(calls[0].args).toContain("dev-linux-01.internal");
  expect(calls[0].args[calls[0].args.length - 1]).toContain("/srv/billing");

  // Verify saved folder appears in Machine overview and can be deleted cleanly
  await app.press("id:machine-row-dev-linux-01");
  await app.waitFor("text:Saved Folders");
  expect(app.texts()).toContain("Billing Worker");

  await app.press("label:Delete Billing Worker >> nth=0");
  await app.waitUntil(() => !app.texts().includes("Billing Worker"));
});

test("supports separate user + host machine, console pop-out, and closing session tabs", async () => {
  const calls: SpawnCall[] = [];
  const app = await openOutpost(calls);

  await app.waitFor("id:add-machine-btn");
  await app.press("id:add-machine-btn");
  await app.waitFor("text:Add pre-defined machine");
  await app.type("id:machine-name-input", "ops-host");
  await app.type("id:machine-host-input", "ops.internal");
  await app.type("id:machine-user-input", "opsadmin");
  await app.press("id:machine-save-btn");

  await app.waitFor("text:opsadmin@ops.internal");
  await app.press("id:overview-ssh-home-btn");
  await app.waitUntil(() => calls.length === 1);
  await app.waitFor("text:Connected");
  expect(calls[0].args).toContain("opsadmin@ops.internal");

  // Pop out into external Windows Terminal console
  await app.press("label:Open in Windows Console");
  await app.waitUntil(() => calls.length === 2);
  expect(calls[1].command).toBe("wt");
  expect(calls[1].args).toContain("opsadmin@ops.internal");

  await app.press("label:Close terminal session");
  await app.waitUntil(() => !app.shows("text:Connected"));
});

test("supports adding a machine with username@host and creating a T3 project with multiple SSH tabs", async () => {
  const calls: SpawnCall[] = [];
  const app = await openOutpost(calls);

  await app.waitFor("text:dev-linux-01");

  await app.press("id:add-machine-btn");
  await app.waitFor("text:Add pre-defined machine");
  await app.type("id:machine-name-input", "ml-gpu-01");
  await app.type("id:machine-host-input", "mitchell@ml-gpu-01.corp");
  await app.press("id:machine-save-btn");

  await app.waitFor("text:mitchell@ml-gpu-01.corp");

  await app.press("id:new-project-btn");
  await app.waitFor("text:New project");
  await app.type("id:project-name-input", "Inference");
  await app.clear("id:project-folder-input");
  await app.type("id:project-folder-input", "~/models");
  await app.press("id:project-save-btn");

  await app.waitFor("text:Inference");

  await app.press("id:open-project-ssh-btn");
  await app.waitUntil(() => calls.length === 1);
  await app.waitFor("text:Connected");
  expect(calls[0].args).toContain("mitchell@ml-gpu-01.corp");
  expect(calls[0].args[calls[0].args.length - 1]).toContain("~/models");

  await app.press("id:workspace-new-ssh-btn");
  await app.waitUntil(() => calls.length === 2);

  await app.press("id:tab-chat");
  await app.waitFor("text:Provider not wired");
  expect(app.texts().join(" ")).toContain("Inference");
});

test("imports pre-defined hosts from ~/.ssh/config including hosts without user", async () => {
  const calls: SpawnCall[] = [];
  const app = await openOutpost(calls);

  await app.waitFor("id:import-ssh-btn");
  await app.press("id:import-ssh-btn");
  await app.waitFor("text:Import from ~/.ssh/config");
  await app.waitFor("text:bastion-eu");

  expect(app.texts()).toContain("default user");
  expect(app.texts()).toContain("deploy-east");

  await app.press("id:import-confirm-btn");
  await app.waitFor("text:bastion-eu · default user");

  await app.press("label:SSH to deploy-east");
  await app.waitUntil(() => calls.length === 1);
  await app.waitFor("text:Connected");
  expect(calls[0].command).toBe("ssh");
  expect(calls[0].args).toEqual(["-tt", "--", "deploy-east"]);
});

test("respects locked machines.json while still allowing saved folders and SSH", async () => {
  const calls: SpawnCall[] = [];
  const app = await openOutpost(calls, { locked: true });

  await app.waitFor("text:locked-prod-01");
  expect(app.shows("text:Locked")).toBe(true);
  expect(app.shows("id:add-machine-btn")).toBe(false);

  await app.press("id:machine-add-folder-locked-box");
  await app.waitFor("text:Save folder for SSH");
  await app.type("id:folder-label-input", "Config Dir");
  await app.type("id:folder-path-input", "/etc/service");
  await app.press("id:folder-save-btn");

  await app.waitFor("text:Config Dir");
  await app.press("text:Config Dir");
  await app.waitUntil(() => calls.length === 1);
  await app.waitFor("text:Connected");
  expect(calls[0].args).toContain("locked-prod-01.corp");
  expect(calls[0].args[calls[0].args.length - 1]).toContain("/etc/service");
});

test("collapses and expands Projects and Machines sidebar sections", async () => {
  const calls: SpawnCall[] = [];
  const app = await openOutpost(calls);

  await app.waitFor("id:project-row-proj-api-service");
  await app.waitFor("id:machine-row-dev-linux-01");

  await app.press("id:toggle-projects-section");
  await app.waitUntil(() => !app.shows("id:project-row-proj-api-service"));
  expect(app.shows("id:machine-row-dev-linux-01")).toBe(true);

  await app.press("id:toggle-projects-section");
  await app.waitFor("id:project-row-proj-api-service");

  await app.press("id:toggle-machines-section");
  await app.waitUntil(() => !app.shows("id:machine-row-dev-linux-01"));
  expect(app.shows("id:project-row-proj-api-service")).toBe(true);

  await app.press("id:toggle-machines-section");
  await app.waitFor("id:machine-row-dev-linux-01");
});

function formatMockSnapshot(opts: {
  branch: string;
  upstream?: string;
  ahead?: number;
  behind?: number;
  files: string[];
  branches: Array<{ name: string; current: boolean; sha: string; subject: string }>;
  commits: Array<{ sha: string; shortSha: string; subject: string }>;
  stashes: Array<{ ref: string; message: string }>;
}): string {
  const m = "___OUTPOST_GIT_SECTION___";
  const branchLines = opts.branches.map(
    (b) =>
      `${b.current ? "*" : " "}|${b.name}|refs/heads/${b.name}|origin/${b.name}||${b.sha}|${b.subject}`,
  );
  const commitLines = opts.commits.map(
    (c) => `${c.sha}\x1f${c.shortSha}\x1fMitchell\x1f2m ago\x1fHEAD -> ${opts.branch}\x1f${c.subject}`,
  );
  const stashLines = opts.stashes.map(
    (s) => `${s.ref}\x1f10m ago\x1f${s.message}`,
  );
  return [
    `${m}:TOPLEVEL`,
    "/srv/api",
    `${m}:STATUS`,
    "# branch.oid abcdef1234567890abcdef1234567890abcdef12",
    `# branch.head ${opts.branch}`,
    ...(opts.upstream ? [`# branch.upstream ${opts.upstream}`] : []),
    `# branch.ab +${opts.ahead ?? 0} -${opts.behind ?? 0}`,
    ...opts.files,
    `${m}:STATE`,
    "none",
    `${m}:BRANCHES`,
    ...branchLines,
    `${m}:LOG`,
    ...commitLines,
    `${m}:STASH`,
    ...stashLines,
  ].join("\n");
}

test("loads right Git sidebar for selected project, inspects diff, stages file, and commits", async () => {
  const spawnCalls: SpawnCall[] = [];
  const runCalls: RunCall[] = [];
  let indexStaged = false;
  let committed = false;

  const app = await openOutpost(
    spawnCalls,
    {
      runCalls,
      onRun: (_command, args) => {
        if (args[0] === "-V") {
          return { code: 0, signal: null, stdout: "", stderr: "OpenSSH_for_Windows" };
        }
        const remoteCmd = args[args.length - 1] ?? "";
        if (remoteCmd.includes("___OUTPOST_GIT_SECTION___:STATUS")) {
          const files = committed
            ? []
            : indexStaged
              ? [
                  "1 M. N... 100644 100644 100644 aaaa bbbb src/staged.ts",
                  "1 M. N... 100644 100644 100644 aaaa bbbb src/index.ts",
                ]
              : [
                  "1 M. N... 100644 100644 100644 aaaa bbbb src/staged.ts",
                  "1 .M N... 100644 100644 100644 aaaa bbbb src/index.ts",
                ];
          return {
            code: 0,
            signal: null,
            stderr: "",
            stdout: formatMockSnapshot({
              branch: "feat/api",
              upstream: "origin/feat/api",
              ahead: committed ? 2 : 1,
              behind: 0,
              files,
              branches: [
                { name: "feat/api", current: true, sha: "abc1234", subject: "api work" },
              ],
              commits: [
                { sha: "abc1234567890abcdef", shortSha: "abc1234", subject: "feat: api work" },
              ],
              stashes: [],
            }),
          };
        }
        if (remoteCmd.includes("'diff'") && remoteCmd.includes("'src/index.ts'")) {
          return {
            code: 0,
            signal: null,
            stderr: "",
            stdout: [
              "diff --git a/src/index.ts b/src/index.ts",
              "--- a/src/index.ts",
              "+++ b/src/index.ts",
              "@@ -1,2 +1,3 @@",
              " export const ok = true;",
              "+const added = true;",
            ].join("\n"),
          };
        }
        if (remoteCmd.includes("'add'") && remoteCmd.includes("'src/index.ts'")) {
          indexStaged = true;
          return { code: 0, signal: null, stdout: "", stderr: "" };
        }
        if (remoteCmd.includes("'commit'")) {
          committed = true;
          return { code: 0, signal: null, stdout: "[feat/api 9999999] feat: ship git panel", stderr: "" };
        }
        return { code: 0, signal: null, stdout: "", stderr: "" };
      },
    },
    1400,
  );

  await app.waitFor("id:git-sidebar-root");
  await app.waitFor("text:STAGED (1)");
  await app.waitFor("text:CHANGES (1)");
  expect(app.texts()).toContain("src/index.ts");

  await app.press("id:git-changed-file-src/index.ts");
  await app.waitFor("id:git-diff-viewer");
  await app.waitFor("text:+const added = true;");

  await app.press("id:git-stage-src/index.ts");
  await app.waitFor("text:STAGED (2)");
  await app.waitFor("text:Working tree clean.");

  await app.type("id:git-commit-message-input", "feat: ship git panel");
  await app.press("id:git-commit-btn");
  await app.waitFor("text:STAGED (0)");
  await app.waitFor("text:Push ↑2");

  const commitCall = runCalls.find((c) =>
    (c.args[c.args.length - 1] ?? "").includes("'commit'"),
  );
  expect(Boolean(commitCall)).toBe(true);
  expect(commitCall!.args[commitCall!.args.length - 1]).toContain("'feat: ship git panel'");
});

test("switches Git sidebar tabs for branches and history, and toggles panel visibility", async () => {
  const spawnCalls: SpawnCall[] = [];
  const runCalls: RunCall[] = [];
  let activeBranch = "main";

  const app = await openOutpost(
    spawnCalls,
    {
      runCalls,
      onRun: (_command, args) => {
        if (args[0] === "-V") {
          return { code: 0, signal: null, stdout: "", stderr: "OpenSSH_for_Windows" };
        }
        const remoteCmd = args[args.length - 1] ?? "";
        if (remoteCmd.includes("___OUTPOST_GIT_SECTION___:STATUS")) {
          return {
            code: 0,
            signal: null,
            stderr: "",
            stdout: formatMockSnapshot({
              branch: activeBranch,
              upstream: `origin/${activeBranch}`,
              files: [],
              branches: [
                { name: "main", current: activeBranch === "main", sha: "abc1234", subject: "init" },
                { name: "feat/other", current: activeBranch === "feat/other", sha: "def5678", subject: "other" },
                ...(activeBranch === "feat/new-ui"
                  ? [{ name: "feat/new-ui", current: true, sha: "abc1234", subject: "init" }]
                  : []),
              ],
              commits: [
                { sha: "abc1234567890abcdef", shortSha: "abc1234", subject: "initial commit" },
              ],
              stashes: [{ ref: "stash@{0}", message: "WIP: saved work" }],
            }),
          };
        }
        if (remoteCmd.includes("'checkout'") && remoteCmd.includes("'-b'")) {
          activeBranch = "feat/new-ui";
          return { code: 0, signal: null, stdout: "", stderr: "" };
        }
        if (remoteCmd.includes("'show'") && remoteCmd.includes("abc1234567890abcdef")) {
          return {
            code: 0,
            signal: null,
            stderr: "",
            stdout: "diff --git a/README.md b/README.md\n@@ -1,1 +1,2 @@\n # App\n+Updated",
          };
        }
        return { code: 0, signal: null, stdout: "", stderr: "" };
      },
    },
    1400,
  );

  await app.waitFor("id:git-tab-branches");
  await app.press("id:git-tab-branches");
  await app.waitFor("text:feat/other");

  await app.type("id:git-new-branch-input", "feat/new-ui");
  await app.press("id:git-create-branch-btn");
  await app.waitFor("text:feat/new-ui");

  await app.press("id:git-tab-history");
  await app.waitFor("text:STASHES (1)");
  await app.press("id:git-commit-row-abc1234");
  await app.waitFor("id:git-diff-viewer");
  await app.waitFor("text:+Updated");

  await app.press("id:git-close-btn");
  await app.waitUntil(() => !app.shows("id:git-sidebar-root"));

  await app.press("id:toggle-git-sidebar-btn");
  await app.waitFor("id:git-sidebar-root");
});

test("preloads multi-level file tree, filters nested files, expands in 0ms, and caches reopened files", async () => {
  const spawnCalls: SpawnCall[] = [];
  const runCalls: RunCall[] = [];
  const sampleCode = "export const version = 42;\nexport function greet() { return 'hi'; }\n";

  const app = await openOutpost(
    spawnCalls,
    {
      runCalls,
      onRun: (_command, args) => {
        if (args[0] === "-V") {
          return { code: 0, signal: null, stdout: "", stderr: "OpenSSH_for_Windows" };
        }
        const remoteCmd = args[args.length - 1] ?? "";
        if (remoteCmd.includes("___OUTPOST_GIT_SECTION___:STATUS")) {
          return {
            code: 0,
            signal: null,
            stderr: "",
            stdout: formatMockSnapshot({
              branch: "main",
              upstream: "origin/main",
              files: ["1 .M N... 100644 100644 100644 aaaa bbbb src/index.ts"],
              branches: [{ name: "main", current: true, sha: "abc1234", subject: "init" }],
              commits: [{ sha: "abc1234567890", shortSha: "abc1234", subject: "init" }],
              stashes: [],
            }),
          };
        }
        if (remoteCmd.includes("___OUTPOST_TREE_DEPTH___:4")) {
          return {
            code: 0,
            signal: null,
            stderr: "",
            stdout: [
              "___OUTPOST_TREE_DEPTH___:4",
              "d\t.git",
              "d\tnode_modules",
              "d\tsrc",
              "d\tsrc/nested",
              "f\tsrc/nested/deepFile.ts",
              "f\tsrc/index.ts",
              "f\tsrc/utils.ts",
              "f\t.env",
              "f\tpackage.json",
            ].join("\n"),
          };
        }
        if (remoteCmd.includes("cd -- '/srv/api/node_modules'") && remoteCmd.includes('printf "d\\t%s\\n"')) {
          return {
            code: 0,
            signal: null,
            stderr: "",
            stdout: "d\tnsh\n",
          };
        }
        if (remoteCmd.includes("f='src/index.ts'") && remoteCmd.includes("___OUTPOST_FILE_META___")) {
          return {
            code: 0,
            signal: null,
            stderr: "",
            stdout: `___OUTPOST_FILE_META___:${sampleCode.length}\n${sampleCode}`,
          };
        }
        return { code: 0, signal: null, stdout: "", stderr: "" };
      },
    },
    1400,
  );

  // Wait for background tree preload to finish even while Git tab is active, then switch to Files.
  await app.waitUntil(() =>
    runCalls.some((c) => (c.args[c.args.length - 1] ?? "").includes("___OUTPOST_TREE_DEPTH___:4")),
  );
  await app.press("id:right-tab-files");
  await app.waitFor("id:file-explorer-root");
  await app.waitFor("text:package.json");
  expect(app.shows("id:file-tree-file-.env")).toBe(false);

  // Instant tree-wide search across un-expanded preloaded directories without extra SSH calls.
  const callsBeforeFilter = runCalls.length;
  await app.type("id:files-filter-input", "deepFile");
  await app.waitFor("id:file-tree-file-src/nested/deepFile.ts");
  expect(runCalls.length).toBe(callsBeforeFilter);
  await app.clear("id:files-filter-input");
  await app.waitUntil(() => !app.shows("id:file-tree-file-src/nested/deepFile.ts"));

  // Toggle hidden dotfiles on
  await app.press("id:files-hidden-toggle-btn");
  await app.waitFor("id:file-tree-file-.env");

  // Expanding preloaded `src` folder takes 0 extra SSH calls.
  const callsBeforeExpandSrc = runCalls.length;
  await app.press("id:file-tree-dir-src");
  await app.waitFor("id:file-tree-file-src/index.ts");
  expect(runCalls.length).toBe(callsBeforeExpandSrc);

  // Expanding pruned `node_modules` lazy-loads on demand.
  await app.press("id:file-tree-dir-node_modules");
  await app.waitFor("id:file-tree-dir-node_modules/nsh");

  // Opening `src/index.ts` reads over SSH once, then closing + reopening uses LRU cache (0 SSH calls).
  await app.press("id:file-tree-file-src/index.ts");
  await app.waitFor("id:code-viewer-pane");
  await app.waitFor("text:src/index.ts");
  await app.waitFor("text:TS");
  const fileReadCount = () =>
    runCalls.filter((c) => (c.args[c.args.length - 1] ?? "").includes("f='src/index.ts'")).length;
  expect(fileReadCount()).toBe(1);

  await app.press("id:code-viewer-find-btn");
  await app.waitFor("id:code-viewer-search-input");

  await app.press("id:code-viewer-close-btn");
  await app.waitUntil(() => !app.shows("id:code-viewer-pane"));

  await app.press("id:file-tree-file-src/index.ts");
  await app.waitFor("id:code-viewer-pane");
  expect(fileReadCount()).toBe(1);
});
