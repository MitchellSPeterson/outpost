import { Canvas, Path2D, token } from "nsh";

export type IconName =
  | "terminal"
  | "server"
  | "folder"
  | "folder-plus"
  | "layers"
  | "plus"
  | "play"
  | "refresh"
  | "x"
  | "trash"
  | "edit"
  | "pin"
  | "panel-left"
  | "panel-right"
  | "search"
  | "sparkles"
  | "copy"
  | "check"
  | "chevron-right"
  | "chevron-down"
  | "sun"
  | "moon"
  | "monitor"
  | "lock"
  | "download"
  | "upload"
  | "arrow-down"
  | "minus"
  | "undo"
  | "archive"
  | "file-diff"
  | "file-code"
  | "file-text"
  | "folder-open"
  | "wrap-text"
  | "maximize"
  | "git-branch"
  | "git-commit"
  | "git-merge"
  | "alert"
  | "external-link";

export type IconTone =
  | "foreground"
  | "muted-foreground"
  | "primary-foreground"
  | "destructive"
  | "status-connected"
  | "status-connecting"
  | "status-error"
  | "status-idle"
  | "ai-accent";

const ICON_PATHS: Record<IconName, string[]> = {
  terminal: ["M4 17l6-6-6-6", "M12 19h8"],
  server: [
    "M3 4h18a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z",
    "M3 14h18a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z",
    "M6 7h.01",
    "M6 17h.01",
  ],
  folder: [
    "M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6z",
  ],
  "folder-plus": [
    "M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6z",
    "M12 10v6",
    "M9 13h6",
  ],
  layers: [
    "M12 3l9 4.5-9 4.5-9-4.5L12 3z",
    "M3 12l9 4.5 9-4.5",
    "M3 16.5l9 4.5 9-4.5",
  ],
  plus: ["M12 5v14", "M5 12h14"],
  play: ["M6 4l14 8-14 8V4z"],
  refresh: [
    "M3 12a9 9 0 0 1 15-6.7L21 8",
    "M21 3v5h-5",
    "M21 12a9 9 0 0 1-15 6.7L3 16",
    "M8 16H3v5",
  ],
  x: ["M18 6L6 18", "M6 6l12 12"],
  trash: [
    "M3 6h18",
    "M8 6V4h8v2",
    "M19 6l-1 14H6L5 6",
    "M10 11v6",
    "M14 11v6",
  ],
  edit: [
    "M12 20h9",
    "M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z",
  ],
  pin: [
    "M12 17v5",
    "M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6a1 1 0 0 1 1-1h1V3H7v2h1a1 1 0 0 1 1 1v4.76z",
  ],
  "panel-left": [
    "M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5z",
    "M9 3v18",
  ],
  "panel-right": [
    "M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5z",
    "M15 3v18",
  ],
  search: ["M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z", "M21 21l-4.3-4.3"],
  sparkles: [
    "M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3z",
    "M5 17l.9 2.1L8 20l-2.1.9L5 23l-.9-2.1L2 20l2.1-.9L5 17z",
    "M19 3l.7 1.6L21.3 5l-1.6.7L19 7.3l-.7-1.6L16.7 5l1.6-.7L19 3z",
  ],
  copy: [
    "M9 9h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z",
    "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
  ],
  check: ["M20 6L9 17l-5-5"],
  "chevron-right": ["M9 6l6 6-6 6"],
  "chevron-down": ["M6 9l6 6 6-6"],
  sun: [
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
    "M12 2v2",
    "M12 20v2",
    "M4.93 4.93l1.41 1.41",
    "M17.66 17.66l1.41 1.41",
    "M2 12h2",
    "M20 12h2",
    "M6.34 17.66l-1.41 1.41",
    "M19.07 4.93l-1.41 1.41",
  ],
  moon: ["M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"],
  monitor: [
    "M3 4h18a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z",
    "M8 20h8",
    "M12 16v4",
  ],
  lock: [
    "M5 11h14a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1z",
    "M7 11V7a5 5 0 0 1 10 0v4",
  ],
  download: [
    "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4",
    "M7 10l5 5 5-5",
    "M12 15V3",
  ],
  upload: [
    "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4",
    "M17 8l-5-5-5 5",
    "M12 3v12",
  ],
  "arrow-down": ["M12 5v14", "M19 12l-7 7-7-7"],
  minus: ["M5 12h14"],
  undo: [
    "M3 7v6h6",
    "M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13",
  ],
  archive: [
    "M3 4h18v4H3z",
    "M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8",
    "M10 12h4",
  ],
  "file-diff": [
    "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z",
    "M14 2v6h6",
    "M9 13h6",
    "M12 10v6",
    "M9 19h6",
  ],
  "file-code": [
    "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z",
    "M14 2v6h6",
    "M10 13l-2 2 2 2",
    "M14 17l2-2-2-2",
  ],
  "file-text": [
    "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z",
    "M14 2v6h6",
    "M16 13H8",
    "M16 17H8",
    "M10 9H8",
  ],
  "folder-open": [
    "M6 14l1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2",
  ],
  "wrap-text": [
    "M3 6h18",
    "M3 12h15a3 3 0 1 1 0 6h-4",
    "M16 16l-2 2 2 2",
    "M3 18h7",
  ],
  maximize: [
    "M15 3h6v6",
    "M9 21H3v-6",
    "M21 3l-7 7",
    "M3 21l7-7",
  ],
  "git-branch": [
    "M6 3v12",
    "M18 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    "M6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    "M18 12a9 9 0 0 1-9 9",
  ],
  "git-commit": [
    "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    "M3 12h6",
    "M15 12h6",
  ],
  "git-merge": [
    "M18 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    "M6 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    "M6 21V9a9 9 0 0 0 9 9",
  ],
  alert: [
    "M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z",
    "M12 9v4",
    "M12 17h.01",
  ],
  "external-link": [
    "M15 3h6v6",
    "M10 14L21 3",
    "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
  ],
};

export function Icon(props: {
  name: IconName;
  size?: number;
  tone?: IconTone;
  strokeWidth?: number;
}) {
  const size = () => props.size ?? 15;
  return (
    <Canvas
      style={{
        pointerEvents: "none",
        width: size(),
        height: size(),
      }}
      draw={(cx, { width }) => {
        const stroke = token(props.tone ?? "foreground");
        cx.scale(width / 24, width / 24);
        cx.strokeStyle = stroke;
        cx.lineWidth = props.strokeWidth ?? 1.9;
        cx.lineCap = "round";
        cx.lineJoin = "round";
        for (const d of ICON_PATHS[props.name]) {
          cx.stroke(new Path2D(d));
        }
      }}
    />
  );
}
