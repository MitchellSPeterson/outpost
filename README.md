# Outpost

Outpost is a Windows desktop SSH workspace inspired by T3 Code and Codex, built with [Native Shell](https://nsh.dev/) (`nsh`).

It locks SSH connections down to a pre-defined machine list, keeps SSH usernames optional (supporting bare hosts, `username@host`, and separate user overrides), saves per-machine folders for one-click SSH, groups sessions under Projects, and includes an integration point for a work AI chat tool.

## Features

- **Pre-defined machines only.** Connections come from saved machines or a deployed `machines.json` file rather than arbitrary host inputs. Set `"locked": true` in a sidecar `machines.json` to prevent users from adding or deleting machines while still letting them save folders and open SSH sessions.
- **Flexible SSH target formats.** Leave the SSH user blank to fall back to `~/.ssh/config` or your Windows username, write `username@host` (including `DOMAIN\user@host` or `user@corp.local@host`), or set a separate SSH user override.
- **Saved folders per machine.** Store directories like `/srv/api`, `~/workspace`, or `C:\work\repo` on each machine, pin favorites, and open an interactive shell straight into that directory. Targets support POSIX shells, Windows PowerShell, and Windows `cmd.exe`.
- **Projects.** Bind a named project to a pre-defined machine and remote folder, with collapsible live SSH session tabs under each project.
- **Real Windows ConPTY terminals.** The Rust extension in `ext/outpost-native` spawns OpenSSH (`ssh.exe`) inside a native pseudo-terminal (`portable-pty`) and streams UTF-8 output into Native Shell's `Terminal` view.
- **AI chat hook.** Each project includes an AI Chat tab wired through `AiChatProvider` in `src/ai/provider.ts` and `registerAiProvider` in `src/ai/registry.ts`.

## Windows prerequisites

Because Outpost compiles a native Rust extension (`ext/outpost-native`), building or running on Windows requires the MSVC C++ linker (`link.exe`):

1. Windows 10 1809+ or Windows 11 with the built-in OpenSSH Client (`C:\Windows\System32\OpenSSH\ssh.exe`).
2. [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with the **Desktop development with C++** workload (required by Rust's `x86_64-pc-windows-msvc` target for `link.exe`):

```powershell
winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

3. [Rust](https://rustup.rs/) (stable MSVC toolchain).
4. [Native Shell CLI](https://nsh.dev/docs/installation) (`v0.7.2` or newer):

```powershell
irm https://nsh.dev/install.ps1 | iex
```

Open a new PowerShell window after installing Visual Studio Build Tools, Rust, and `nsh`.

## Running and packaging on Windows

```powershell
# Type-check Rust and TSX
nsh check

# Run Rust unit/PTY tests and headless TSX tests
nsh test

# Launch the Windows desktop app
nsh run --target windows

# Build a distributable Windows folder and Outpost.zip under dist\
nsh package --target windows -o dist
```

## Pre-defined machines (`machines.json`)

Outpost looks for `machines.json` in two places on Windows, in order:

1. Next to `Outpost.exe` (sidecar file for team distribution).
2. `%APPDATA%\dev.mitchellpeterson.outpost\machines.json` (per-user config).

See [`machines.example.json`](machines.example.json) for a working template. Setting `"locked": true` in a sidecar `machines.json` disables adding, editing, or removing machines in the UI while keeping per-machine saved folders writable in local storage.

You can also import `Host` entries from your existing `%USERPROFILE%\.ssh\config` directly inside the app. Hosts without a `User` directive keep their user unset.

## Wiring your work AI tool

Open [`src/ai/provider.ts`](src/ai/provider.ts) and implement `AiChatProvider`:

```ts
import { registerAiProvider } from "./src/ai/registry";

registerAiProvider({
  id: "work-ai",
  name: "Work AI",
  description: "Internal engineering assistant",
  configured: true,
  async *sendMessage(ctx) {
    // Call your internal endpoint or CLI with ctx.project, ctx.machine, ctx.folderPath, and ctx.messages
    yield { type: "delta", text: `Connected to ${ctx.project.name} at ${ctx.folderPath}` };
    yield { type: "done" };
  },
});
```

Chat responses render natively through Native Shell's `TextView` Markdown component.

## Keyboard shortcuts

Shortcuts use `Ctrl+Shift+*` so standard terminal control keys (`Ctrl+C`, `Ctrl+D`, `Ctrl+K`, `Ctrl+L`, `Ctrl+R`, `Ctrl+W`, `Ctrl+Z`, `Tab`, `Escape`) reach the remote SSH shell untouched.

| Shortcut | Action |
|---|---|
| `Ctrl+Shift+P` or `Ctrl+Shift+K` | Open command palette |
| `Ctrl+Shift+B` | Toggle sidebar |
| `Ctrl+Shift+N` | New project |
| `Ctrl+Shift+T` | Open SSH terminal in selected project or machine |
| `Ctrl+Shift+W` | Close active SSH terminal tab |
