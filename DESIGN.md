# Outpost Design Standards

## Product thesis

Outpost is a Windows desktop SSH workspace modeled after T3 Code / Codex for work.
The workspace keeps chrome quiet and high-contrast so remote terminals, pre-defined
machines, saved folders, and project context stay easy to scan across long sessions.

## Target platform

- **Windows desktop** (Win32 / Direct2D via Native Shell prebuilt TSX runtime, no Rust toolchain required):
  - Custom `TitleBar` (`height: 40`, `titleBar.style: "hidden"`) keeps native Windows caption buttons clear.
  - Resizable two-column desktop split (`Sidebar` 220..420pt, default 280pt; workspace fills the remainder).
  - Terminal-safe keyboard shortcuts using `Ctrl+Shift+*` so standard shell keys (`Ctrl+C`, `Ctrl+D`, `Ctrl+K`, `Ctrl+L`, `Ctrl+R`, `Ctrl+W`, `Ctrl+Z`, `Tab`, `Escape`) reach the remote shell untouched.

## Visual tokens

All colors, radii, and surface roles live in `theme.json` and resolve in both light and dark modes.
Presentation files (`App.tsx` and `src/`) must never embed raw hex, RGBA, or Tailwind palette classes.

- **Surfaces**: `background`, `sidebar`, `card`, `popover`, `surface-raised`, `surface-inset`, `terminal-bg`, `terminal-chrome`.
- **Foregrounds & borders**: `foreground`, `muted-foreground`, `border`, `sidebar-border`, `input`, `ring`.
- **Interactive states**: `hover`, `active`, `accent`, `primary`, `secondary`, `destructive`.
- **Semantic status**: `status-connected` (+ `-tint`), `status-connecting` (+ `-tint`), `status-error` (+ `-tint`), `status-idle` (+ `-tint`), `ai-accent` (+ `-tint`).
- **Radii**: `radius` (8px containers/dialogs), `radius-card` (10px cards), `radius-control` (6px buttons/inputs/rows), `radius-pill` (999px status pills).

## Typography and spacing

- Control heights: `xs` = 24pt, `sm` = 28pt, `md` = 34pt; inputs = 36pt (`h-9`).
- Terminal: monospace font (`font-mono`), `13pt` font size, `18pt` line height, `5000` scrollback lines.
- Sidebar density: compact `28pt` rows for sessions and saved folders, `32pt` headers for projects and machines.

## Reusable `src/ui/` layer

All screen and dialog components compose from `src/ui/` wrappers around `nsh/base`:
- `Icons` (`Canvas` + `Path2D` strokes reading reactive `token(...)`)
- `Button` (`primary`, `secondary`, `ghost`, `danger`; `xs`, `sm`, `md`, `icon`)
- `Dialog` (desktop border + shadow, transparent backdrop)
- `Field` (label, `Input`, optional hint, inline `destructive` error)
- `Badge` (semantic status pills)
- `SegmentedControl` (concentric `Tabs` + sliding indicator)
- `EmptyState`

## Motion inventory

| Surface / Control | Trigger | Mechanism | Motion & Timing | Reduced Motion |
|---|---|---|---|---|
| `Button` & row actions | Pointer hover / press | `transition-colors` + `active:scale-[0.98]` | 120ms color wash, subtle 0.98 press scale | Native NSH transition handling |
| `SegmentedControl` | Switch Terminal / AI Chat | `Tabs` `indicatorClass` | Native spring indicator slide inside `p-0.5` track | Instant snap when reduced motion active |
| `Dialog` / `CommandPalette` | Open / close modal | `BaseDialog` `animation="fade"` | Native fade in/out | Immediate when reduced motion active |
| Sidebar Project / Machine tree | Expand / collapse | Native layout update on toggle | Chevron orientation + immediate row reveal | Immediate |
| Connecting session badge | Session state `"connecting"` | Semantic `status-connecting` badge | Clear label + tint change on `connected` / `exited` | Static tint |

## Accessibility

- Every icon-only button has an explicit `accessibilityLabel`.
- Modal dialogs return focus to the trigger via `nsh/base` `Dialog`.
- Status never relies on color alone: pills pair tint/dot with text labels (`Connected`, `Connecting`, `Exited`).
