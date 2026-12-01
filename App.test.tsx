import type { SshConnectOptions } from "outpost-native";
import { expect, open, test } from "nsh/test";

function createTestStubs(connectCalls: SshConnectOptions[], options?: { locked?: boolean }) {
  const locked = Boolean(options?.locked);
  const machinesFromDisk = locked
    ? [
        {
          id: "locked-box",
          name: "locked-prod-01",
          host: "locked-prod-01.corp",
          user: null,
          port: null,
          identityFile: null,
          remoteShell: "posix",
          description: "Managed by IT",
          extraArgs: null,
          savedFolders: [
            {
              id: "locked-f1",
              label: "Service Logs",
              path: "/var/log/service",
              pinned: true,
            },
          ],
        },
      ]
    : [];

  return {
    "outpost-native": {
      "Ssh.detectSshBinary": "C:\\Windows\\System32\\OpenSSH\\ssh.exe",
      "Ssh.loadMachinesConfig": {
        sourcePath: locked ? "C:\\Program Files\\Outpost\\machines.json" : null,
        locked,
        machines: machinesFromDisk,
      },
      "Ssh.saveMachinesConfig": "C:\\Users\\test\\AppData\\Roaming\\dev.mitchellpeterson.outpost\\machines.json",
      "Ssh.buildCommandPreview": "ssh.exe -- dev-linux-01.internal",
      "Ssh.parseSshConfig": [
        {
          alias: "bastion-eu",
          hostName: "10.90.1.5",
          user: null,
          port: 22,
          identityFile: null,
        },
        {
          alias: "deploy-east",
          hostName: "10.90.2.8",
          user: "deploy",
          port: 2222,
          identityFile: "~/.ssh/id_work",
        },
      ],
      "Ssh.connect": async (
        opts: SshConnectOptions,
        onData?: (data: string) => void,
      ) => {
        connectCalls.push(opts);
        const dest = opts.user ? `${opts.user}@${opts.host}` : opts.host;
        if (typeof onData === "function") {
          onData(`Connected to ${dest}\r\n`);
        }
        return {
          alive: true,
          commandPreview: `ssh.exe -- ${dest}`,
        };
      },
    },
  };
}

test("connects to pre-defined machine without user and with inline username@host", async () => {
  const calls: SshConnectOptions[] = [];
  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1280,
    height: 820,
    modules: createTestStubs(calls),
  });

  await app.waitFor("text:dev-linux-01");
  expect(app.texts()).toContain("dev-linux-01.internal · default user");
  expect(app.texts()).toContain("deploy@10.20.4.18");

  // Launch SSH on machine with NO user defined
  await app.press("id:machine-home-ssh-dev-linux-01");
  await app.waitFor("text:Connected");
  expect(calls.length).toBe(1);
  expect(calls[0].host).toBe("dev-linux-01.internal");
  expect(calls[0].user ?? null).toBe(null);

  // Launch SSH on machine using inline username@host
  await app.press("id:machine-home-ssh-build-box-02");
  await app.waitUntil(() => calls.length === 2);
  expect(calls[1].host).toBe("deploy@10.20.4.18");
  expect(calls[1].user ?? null).toBe(null);
});

test("adds, launches, and deletes saved folders per machine", async () => {
  const calls: SshConnectOptions[] = [];
  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1280,
    height: 820,
    modules: createTestStubs(calls),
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
  expect(calls[0].host).toBe("dev-linux-01.internal");
  expect(calls[0].folder).toBe("/srv/billing");

  // Verify saved folder appears in Machine overview and can be deleted cleanly
  await app.press("id:machine-row-dev-linux-01");
  await app.waitFor("text:Saved Folders");
  expect(app.texts()).toContain("Billing Worker");

  await app.press("label:Delete Billing Worker >> nth=0");
  await app.waitUntil(() => !app.texts().includes("Billing Worker"));
});

test("supports separate user + host machine and closing session tabs", async () => {
  const calls: SshConnectOptions[] = [];
  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1280,
    height: 820,
    modules: createTestStubs(calls),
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
  expect(calls[0].host).toBe("ops.internal");
  expect(calls[0].user).toBe("opsadmin");

  await app.press("label:Close terminal session");
  await app.waitUntil(() => !app.shows("text:Connected"));
});

test("supports adding a machine with username@host and creating a T3 project with multiple SSH tabs", async () => {
  const calls: SshConnectOptions[] = [];
  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1280,
    height: 820,
    modules: createTestStubs(calls),
  });

  await app.waitFor("text:dev-linux-01");

  // Add a new pre-defined machine with username@host syntax
  await app.press("id:add-machine-btn");
  await app.waitFor("text:Add pre-defined machine");
  await app.type("id:machine-name-input", "ml-gpu-01");
  await app.type("id:machine-host-input", "mitchell@ml-gpu-01.corp");
  await app.press("id:machine-save-btn");

  await app.waitFor("text:mitchell@ml-gpu-01.corp");

  // Create a new Project bound to that machine & folder
  await app.press("id:new-project-btn");
  await app.waitFor("text:New project");
  await app.type("id:project-name-input", "Inference");
  await app.clear("id:project-folder-input");
  await app.type("id:project-folder-input", "~/models");
  await app.press("id:project-save-btn");

  await app.waitFor("text:Inference");

  // Open two SSH sessions in the active project and verify tab state
  await app.press("id:open-project-ssh-btn");
  await app.waitUntil(() => calls.length === 1);
  await app.waitFor("text:Connected");
  expect(calls[0].host).toBe("mitchell@ml-gpu-01.corp");
  expect(calls[0].folder).toBe("~/models");

  await app.press("id:workspace-new-ssh-btn");
  await app.waitUntil(() => calls.length === 2);

  // Switch to AI Chat tab and verify project-scoped provider hook state
  await app.press("id:tab-chat");
  await app.waitFor("text:Provider not wired");
  expect(app.texts().join(" ")).toContain("Inference");
});

test("imports pre-defined hosts from ~/.ssh/config including hosts without user", async () => {
  const calls: SshConnectOptions[] = [];
  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1280,
    height: 820,
    modules: createTestStubs(calls),
  });

  await app.waitFor("id:import-ssh-btn");
  await app.press("id:import-ssh-btn");
  await app.waitFor("text:Import from ~/.ssh/config");

  expect(app.texts()).toContain("bastion-eu");
  expect(app.texts()).toContain("default user");
  expect(app.texts()).toContain("deploy-east");

  await app.press("id:import-confirm-btn");
  await app.waitFor("text:bastion-eu · default user");
});

test("respects locked machines.json while still allowing saved folders and SSH", async () => {
  const calls: SshConnectOptions[] = [];
  const app = await open("./App.tsx", {
    platform: "windows",
    width: 1280,
    height: 820,
    modules: createTestStubs(calls, { locked: true }),
  });

  await app.waitFor("text:locked-prod-01");
  expect(app.shows("text:Locked")).toBe(true);
  expect(app.shows("id:add-machine-btn")).toBe(false);

  // Still allows saving folders and launching SSH on the locked machine
  await app.press("id:machine-add-folder-locked-box");
  await app.waitFor("text:Save folder for SSH");
  await app.type("id:folder-label-input", "Config Dir");
  await app.type("id:folder-path-input", "/etc/service");
  await app.press("id:folder-save-btn");

  await app.waitFor("text:Config Dir");
  await app.press("text:Config Dir");
  await app.waitUntil(() => calls.length === 1);
  await app.waitFor("text:Connected");
  expect(calls[0].host).toBe("locked-prod-01.corp");
  expect(calls[0].folder).toBe("/etc/service");
});
