import { expect, test } from "nsh/test";
import { buildSshArgs, formatCommandPreview } from "./src/ssh/args";
import { parseSshConfigText } from "./src/ssh/config";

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
