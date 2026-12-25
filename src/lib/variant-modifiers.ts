// Compact, independently authored glyphs around (0, 0). All coordinates fit
// inside the 8 × 8 modifier area and inherit the icon's 2-unit round stroke.
export type ModifierCategory = "States" | "Navigation" | "Media" | "Symbols";
export type Modifier = {
  id: string;
  label: string;
  category: ModifierCategory;
  paths: readonly string[];
};
const make = (category: ModifierCategory, id: string, label: string, ...paths: string[]): Modifier =>
  ({ category, id, label, paths });

export const VARIANT_MODIFIERS: readonly Modifier[] = [
  make("States", "plus", "Plus", "M-3 0H3", "M0 -3V3"),
  make("States", "minus", "Minus", "M-3 0H3"),
  make("States", "check", "Check", "M-3 0l2 2 4 -4"),
  make("States", "x", "Cross", "M-2.5 -2.5l5 5", "M2.5 -2.5l-5 5"),
  make("States", "alert", "Alert", "M0 -3V0", "M0 3h.01"),
  make("States", "info", "Info", "M0 -3h.01", "M0 0V3"),
  make("States", "question", "Question", "M-2.5 -1A2.5 2.5 0 1 1 0 1.5", "M0 3.5h.01"),
  make("States", "lock", "Lock", "M-2 -1v-1a2 2 0 0 1 4 0v1", "M-3 -1H3V3H-3Z"),
  make("States", "unlock", "Unlock", "M-2 -1V-2.5Q-2 -4 0 -4Q1 -4 1.5 -3.5", "M-3 -1H3V3H-3Z"),
  make("States", "clock", "Clock", "M0 -3a3 3 0 1 1 0 6a3 3 0 1 1 0 -6", "M0 -1.5V0l1 1"),
  make("States", "power", "Power", "M0 -3.5V-.5", "M-2.5 -1.8a3 3 0 1 0 5 0"),
  make("States", "search", "Search", "M-1 -3a2 2 0 1 1 0 4a2 2 0 1 1 0 -4", "M.5 .5L3 3"),

  make("Navigation", "arrow-up", "Arrow up", "M0 3V-3", "M-2.5 -.5 0 -3 2.5 -.5"),
  make("Navigation", "arrow-right", "Arrow right", "M-3 0H3", "M.5 -2.5 3 0 .5 2.5"),
  make("Navigation", "arrow-down", "Arrow down", "M0 -3V3", "M-2.5 .5 0 3 2.5 .5"),
  make("Navigation", "arrow-left", "Arrow left", "M3 0H-3", "M-.5 -2.5 -3 0 -.5 2.5"),
  make("Navigation", "arrow-up-right", "Arrow up right", "M-2.5 2.5l5 -5", "M-1.5 -2.5h4v4"),
  make("Navigation", "arrow-down-right", "Arrow down right", "M-2.5 -2.5l5 5", "M-1.5 2.5h4v-4"),
  make("Navigation", "arrow-down-left", "Arrow down left", "M2.5 -2.5l-5 5", "M1.5 2.5h-4v-4"),
  make("Navigation", "arrow-up-left", "Arrow up left", "M2.5 2.5l-5 -5", "M1.5 -2.5h-4v4"),
  make("Navigation", "chevron-up", "Chevron up", "M-3 1.5 0 -1.5 3 1.5"),
  make("Navigation", "chevron-right", "Chevron right", "M-1.5 -3 1.5 0 -1.5 3"),
  make("Navigation", "chevron-down", "Chevron down", "M-3 -1.5 0 1.5 3 -1.5"),
  make("Navigation", "chevron-left", "Chevron left", "M1.5 -3 -1.5 0 1.5 3"),
  make("Navigation", "download", "Download", "M0 -3.5V1", "M-2 -1 0 1 2 -1", "M-3 3H3"),
  make("Navigation", "upload", "Upload", "M0 1V-3.5", "M-2 -1.5 0 -3.5 2 -1.5", "M-3 3H3"),
  make("Navigation", "refresh", "Refresh", "M2.8 -1.1A3 3 0 1 0 2.5 1.7", "M2.8 -3V-.8H.5"),
  make("Navigation", "external", "External", "M-3 0V3H0", "M-.5 -3H3V.5", "M-2 2 3 -3"),

  make("Media", "play", "Play", "M-2.5 -3 3 0 -2.5 3Z"),
  make("Media", "pause", "Pause", "M-1.7 -3V3", "M1.7 -3V3"),
  make("Media", "stop", "Stop", "M-2.5 -2.5H2.5V2.5H-2.5Z"),
  make("Media", "record", "Record", "M0 -2.7a2.7 2.7 0 1 1 0 5.4a2.7 2.7 0 1 1 0 -5.4"),
  make("Media", "fast-forward", "Fast forward", "M-3 -2.5 0 0 -3 2.5", "M.5 -2.5 3.5 0 .5 2.5"),
  make("Media", "rewind", "Rewind", "M3 -2.5 0 0 3 2.5", "M-.5 -2.5 -3.5 0 -.5 2.5"),
  make("Media", "music", "Music", "M-1 2.5V-2.5l3.5 -1v4.5", "M-1 2.5h-1.5", "M2.5 1H1"),
  make("Media", "volume", "Volume", "M-3 -1H-1L1 -3V3L-1 1H-3Z", "M3 -1v2"),
  make("Media", "wave", "Wave", "M-3 0v1", "M-1 -2v4", "M1 -3v6", "M3 -1v2"),
  make("Media", "headphones", "Headphones", "M-3 2V0a3 3 0 0 1 6 0v2", "M-3 2h1", "M3 2H2"),

  make("Symbols", "dot", "Dot", "M0 0h.01"),
  make("Symbols", "ellipsis", "Ellipsis", "M-3 0h.01", "M0 0h.01", "M3 0h.01"),
  make("Symbols", "heart", "Heart", "M0 3 -3 -0.2A2 2 0 0 1 0 -2a2 2 0 0 1 3 1.8Z"),
  make("Symbols", "star", "Star", "M0 -3.5 1.1 -1.1 3.7 -.9 1.8 .8 2.3 3 0 1.8 -2.3 3 -1.8 .8 -3.7 -.9 -1.1 -1.1Z"),
  make("Symbols", "sparkle", "Sparkle", "M0 -3.5Q.5 -.5 3.5 0Q.5 .5 0 3.5Q-.5 .5 -3.5 0Q-.5 -.5 0 -3.5Z"),
  make("Symbols", "bolt", "Bolt", "M.5 -3.5 -2.5 .5H.5L-.5 3.5 2.5 -.5H-.5Z"),
  make("Symbols", "flag", "Flag", "M-2.5 3.5V-3H3L1 -.8 3 1H-2.5"),
  make("Symbols", "bookmark", "Bookmark", "M-2.5 -3H2.5V3L0 1.5 -2.5 3Z"),
  make("Symbols", "diamond", "Diamond", "M0 -3.5 3.5 0 0 3.5 -3.5 0Z"),
  make("Symbols", "user", "User", "M0 -3a1.5 1.5 0 1 1 0 3a1.5 1.5 0 1 1 0 -3", "M-3 3a3 3 0 0 1 6 0"),
  make("Symbols", "divide", "Divide", "M-3 0H3", "M0 -3h.01", "M0 3h.01"),
  make("Symbols", "percent", "Percent", "M-2.5 2.5l5 -5", "M-2.5 -2.5h.01", "M2.5 2.5h.01"),
] as const;

export const MODIFIER_CATEGORIES: readonly ModifierCategory[] = ["States", "Navigation", "Media", "Symbols"];
