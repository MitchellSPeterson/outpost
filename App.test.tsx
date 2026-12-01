import { expect, open, test } from "nsh/test";

interface SpawnCall {
  command: string;
  args: string[];
  options: unknown;
}

function createTestModules(
  spawnCalls: SpawnCall[],
  options?: {
    locked?: boolean;
    sidecarMachines?: unknown[];
    sshConfigText?: string;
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
      run: async () => ({ code: 0, signal: null, stdout: "", stderr: "OpenSSH_for_Windows" }),
      spawn: (command: string, args: string[] = [], spawnOpts?: unknown) => {
        spawnCalls.push({ command, args, options: spawnOpts });
        return { pid: spawnCalls.length };
      },
    },
  };
}

test("connects to pre-defined machine without user and with inline username@host", async () => {
  const calls: SpawnCall[] = [];
  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1280,
    height: 820,
    modules: createTestModules(calls),
  });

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
  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1280,
    height: 820,
    modules: createTestModules(calls),
  });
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
  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1280,
    height: 820,
    modules: createTestModules(calls),
  });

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
  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1280,
    height: 820,
    modules: createTestModules(calls),
  });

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
  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1280,
    height: 820,
    modules: createTestModules(calls),
  });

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
  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1280,
    height: 820,
    modules: createTestModules(calls, { locked: true }),
  });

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
  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1280,
    height: 820,
    modules: createTestModules(calls),
  });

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
