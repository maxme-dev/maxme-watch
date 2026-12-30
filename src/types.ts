export type Outcome = "security" | "changed" | "deadline" | "affects" | "broken" | "update" | "notice" | "wait" | "unknown" | "ignore";
export type Action = "update" | "replace" | "remove" | "wait" | "review";
export interface Power { type: "hook" | "permission" | "mcp" | "network" | "script"; detail: string }
/** Something a script does, and the first place it does it. `strong` is what a harmful update would need. */
export interface Does { kind: "download" | "hidden" | "secret" | "startup" | "unread" | "run" | "eval" | "write" | "connect"; detail: string; file: string; line?: number; times?: number; strong?: boolean }
export interface Match { repo: string; file: string; line: number; kind: "live" | "config" | "doc" | "test" }

/** How soon to look, from 0 to 100, and why. */
export interface Rating { score: number; why: string[] }
/** What is known about a vulnerable package. `listed`: your project names it itself. `dev`: the lock file says nothing but development needs it. */
export interface AdvisoryFacts { severity: string; listed: boolean; dev?: boolean; exploited?: boolean }

export interface Finding {
  id: string;
  check: "tooling" | "api" | "package" | "code" | "site" | "cloud" | "computer";
  item: string;
  change: string;
  outcome: Outcome;
  action: Action;
  checked_at: string;
  source_url?: string;
  installed?: string;
  available?: string;
  released_at?: string;
  scopes?: string[];
  new_powers?: Power[];
  changed_files?: string[];
  /** What the scripts do now and didn't before. */
  new_behaviour?: Does[];
  /** Set when there was no earlier record, so `new_behaviour` is everything the changed files do. */
  behaviour_whole?: boolean;
  matches?: Match[];
  packages?: string[];
  /** Changelog entries, newest first. */
  entries?: string[];
  confidence?: "high" | "low";
  deadline?: string;
  /** What to do about it, in one sentence. */
  next?: string;
  rating?: Rating;
  advisory?: AdvisoryFacts;
  /** For plugin updates: the exact content that was reviewed. */
  plugin?: { id: string; hash: string; installs: { scope: string; projectPath?: string }[] };
  /** For changed items: the baseline entries that accepting would replace. */
  baselineKeys?: string[];
  /** For websites: the places their pages load code from. Accepting allows exactly these. */
  scripts?: string[];
  /** For keys left on the computer: one meaningless code per key, to tell a new one from one you have seen. */
  marks?: string[];
  /** Where it is: a meaningless code for each place, made from the file and its text, or for a package from the project. */
  places?: string[];
  /** Why the project's own list says that this is no problem. */
  left?: string;
  /** What each of those items looked like when it was reviewed. */
  seen?: Record<string, string>;
}

export interface PluginInstall { scope: string; version: string; path: string; projectPath?: string }
export interface Plugin { id: string; name: string; marketplace: string; installs: PluginInstall[] }
export interface McpServer { name: string; source: string; def: Record<string, unknown> }
export interface Marketplace { name: string; source: Record<string, unknown>; autoUpdate: boolean; autoUpdateFrom: string; location?: string }
export interface Inventory {
  plugins: Plugin[];
  marketplaces: Marketplace[];
  skills: { name: string; path: string; broken?: boolean }[];
  mcp: McpServer[];
  hookFiles: { file: string; hooks: unknown }[];
  problems: string[];
  /** The projects this was read for. */
  repos?: string[];
}
export interface BaselineEntry { hash: string; label: string; version?: string; powers: Power[]; files?: Record<string, string>; does?: Record<string, number>; approved_at: string; approved_by: "first run" | "you" }
