import { expect, test } from "nsh/test";
import { buildSshArgs, buildSshPoolArgs, formatCommandPreview } from "./src/ssh/args";
import { parseSshConfigText } from "./src/ssh/config";
import { type PoolSpawnedChild, SshCommandPool } from "./src/ssh/pool";

test("buildSshArgs omits user when undefined or blank", () => {
  const args = buildSshArgs({ host: "dev-linux-01.internal", user: "   " }, "console");
  expect(args).toEqual(["--", "dev-linux-01.internal"]);
});

test("buildSshArgs supports inline username@host, Windows DOMAIN\\user@host, AD UPN, and explicit user override", () => {
  expect(buildSshArgs({ host: "alice@dev-box.internal" }, "console")).toEqual([
    "--",
    "alice@dev-box.internal",
  ]);
  expect(buildSshArgs({ host: "CORP\\alice@dev-box.internal" }, "console")).toEqual([
    "--",
    "CORP\\alice@dev-box.internal",
  ]);
  expect(buildSshArgs({ host: "alice@corp.local@dev-box.internal" }, "console")).toEqual([
    "--",
    "alice@corp.local@dev-box.internal",
  ]);
  expect(
    buildSshArgs({ host: "bob@dev-box.internal", user: "alice" }, "console"),
  ).toEqual(["--", "alice@dev-box.internal"]);
});

test("buildSshArgs sets embedded -tt vs console -t, supports -v, and quotes POSIX/PowerShell/cmd folders", () => {
  const embeddedHome = buildSshArgs({ host: "dev-box", cols: 100, rows: 30 }, "embedded");
  expect(embeddedHome).toEqual(["-tt", "--", "dev-box"]);

  const verboseHome = buildSshArgs({ host: "dev-box", verbose: true }, "embedded");
  expect(verboseHome).toEqual(["-tt", "-v", "--", "dev-box"]);

  const embeddedFolder = buildSshArgs(
    { host: "dev-box", folder: "~/my project/it's here" },
    "embedded",
  );
  expect(embeddedFolder[0]).toBe("-tt");
  expect(embeddedFolder[3]).toContain("cd ~/'my project/it'\"'\"'s here'");

  const consoleFolder = buildSshArgs(
    {
      host: "win-box",
      folder: "C:\\work\\don't-break",
      remoteShell: "powershell",
    },
    "console",
  );
  expect(consoleFolder[0]).toBe("-t");
  expect(consoleFolder[3]).toContain("powershell -NoExit");
  expect(consoleFolder[3]).toContain("don''t-break");

  const cmdFolder = buildSshArgs(
    {
      host: "win-box",
      folder: "C:\\work\\repo",
      remoteShell: "cmd",
    },
    "console",
  );
  expect(cmdFolder[3]).toContain("cmd /k");
  expect(cmdFolder[3]).toContain("C:\\work\\repo");
});

test("buildSshArgs rejects option injection and malformed hosts", () => {
  for (const badHost of [
    "",
    "-oProxyCommand=calc",
    "@dev-box",
    "alice@",
    "-oProxyCommand=calc@dev-box",
    "alice@-oProxyCommand=calc",
    "alice bad@dev-box",
  ]) {
    expect(() => buildSshArgs({ host: badHost }, "console")).toThrow();
  }
  expect(() => buildSshArgs({ host: "good-host", user: "bad user" }, "console")).toThrow();
  expect(() => buildSshArgs({ host: "good-host", user: "-oProxyCommand=calc" }, "console")).toThrow();
});

test("formatCommandPreview quotes arguments with spaces cleanly", () => {
  expect(formatCommandPreview("ssh.exe", ["--", "dev-box"])).toBe("ssh.exe -- dev-box");
  expect(formatCommandPreview("ssh.exe", ["-t", "--", "dev-box", "cd /srv/a b"])).toBe(
    "ssh.exe -t -- dev-box 'cd /srv/a b'",
  );
});

test("parseSshConfigText parses hosts with optional user and skips wildcards", () => {
  const cfg = `
# Global defaults
Host *
  ServerAliveInterval 60

Host dev-linux-01
  HostName 10.1.2.30

Host build-box prod-box
  HostName=10.1.2.40
  User deploy
  Port 2222
  IdentityFile "~/.ssh/id_work"
`;
  const hosts = parseSshConfigText(cfg);
  expect(hosts.length).toBe(3);
  expect(hosts[0].alias).toBe("dev-linux-01");
  expect(hosts[0].hostName).toBe("10.1.2.30");
  expect(hosts[0].user).toBe(null);
  expect(hosts[1].alias).toBe("build-box");
  expect(hosts[1].user).toBe("deploy");
  expect(hosts[1].port).toBe(2222);
  expect(hosts[1].identityFile).toBe("~/.ssh/id_work");
  expect(hosts[2].alias).toBe("prod-box");
});

test("buildSshPoolArgs builds persistent sh worker args", () => {
  expect(
    buildSshPoolArgs({
      host: "deploy@10.20.4.18",
      port: 2222,
      identityFile: "~/.ssh/id_work",
    }),
  ).toEqual([
    "-T",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=10",
    "-o",
    "ServerAliveInterval=30",
    "-o",
    "ServerAliveCountMax=3",
    "-p",
    "2222",
    "-i",
    "~/.ssh/id_work",
    "--",
    "deploy@10.20.4.18",
    "sh",
  ]);
});

test("SshCommandPool reuses worker, preserves exact stdout/stderr & exit code, and retries dropped worker", async () => {
  let spawnCount = 0;
  let dropNextEstablishedWrite = false;

  const pool = new SshCommandPool((_cmd, _args) => {
    spawnCount += 1;
    const workerId = spawnCount;
    const listeners: Record<string, Array<(payload: any) => void>> = {};

    const emit = (ev: string, payload: unknown) => {
      for (const fn of listeners[ev] ?? []) {
        fn(payload);
      }
    };

    const child: PoolSpawnedChild = {
      on(ev: string, fn: (payload: any) => void) {
        if (!listeners[ev]) listeners[ev] = [];
        listeners[ev].push(fn);
        return child;
      },
      write(text: string) {
        const match = /___OP_S_([^_]+_[^_]+)___/.exec(text);
        if (!match) return;
        const tok = match[1];

        if (workerId === 1 && dropNextEstablishedWrite) {
          dropNextEstablishedWrite = false;
          setTimeout(() => emit("exit", { code: 255 }), 1);
          return;
        }

        let out = "";
        let err = "";
        let code = 0;
        if (text.includes("CMD_NEWLINE")) {
          out = "hello\n";
        } else if (text.includes("CMD_NO_NEWLINE")) {
          out = "raw-no-nl";
          err = "warn";
          code = 2;
        } else if (text.includes("CMD_EMPTY")) {
          out = "";
        } else if (text.includes("CMD_RETRY")) {
          out = "recovered\n";
        }

        setTimeout(() => {
          emit("stdout", `___OP_S_${tok}___\n${out}\n___OP_E_${tok}___:${code}\n`);
          emit("stderr", `___OP_S_${tok}___\n${err}\n___OP_E_${tok}___:${code}\n`);
        }, 1);
      },
      end() {},
      kill() {},
    };
    return child;
  }, 0);

  const opts = { host: "dev-linux-01.internal" };
  const r1 = await pool.run("ssh", opts, "CMD_NEWLINE");
  const r2 = await pool.run("ssh", opts, "CMD_NO_NEWLINE");
  const r3 = await pool.run("ssh", opts, "CMD_EMPTY");

  expect(spawnCount).toBe(1);
  expect(r1.stdout).toBe("hello\n");
  expect(r1.code).toBe(0);
  expect(r2.stdout).toBe("raw-no-nl");
  expect(r2.stderr).toBe("warn");
  expect(r2.code).toBe(2);
  expect(r3.stdout).toBe("");

  dropNextEstablishedWrite = true;
  const r4 = await pool.run("ssh", opts, "CMD_RETRY");
  expect(spawnCount).toBe(2);
  expect(r4.stdout).toBe("recovered\n");
  pool.closeAll();
});

test("SshCommandPool reports initial connect failure with ssh exit code and stderr", async () => {
  const pool = new SshCommandPool(() => {
    const listeners: Record<string, Array<(payload: any) => void>> = {};
    const child: PoolSpawnedChild = {
      on(ev: string, fn: (payload: any) => void) {
        if (!listeners[ev]) listeners[ev] = [];
        listeners[ev].push(fn);
        return child;
      },
      write() {
        setTimeout(() => {
          for (const fn of listeners.stderr ?? []) {
            fn("Permission denied (publickey).\n");
          }
          for (const fn of listeners.exit ?? []) {
            fn({ code: 255 });
          }
        }, 1);
      },
      end() {},
      kill() {},
    };
    return child;
  }, 0);

  const failed = await pool.run("ssh", { host: "bad-host" }, "true");
  expect(failed.code).toBe(255);
  expect(failed.stderr).toContain("Permission denied");
  pool.closeAll();
});
