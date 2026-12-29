export type Outcome = "security" | "changed" | "deadline" | "affects" | "broken" | "update" | "notice" | "wait" | "unknown" | "ignore";
export type Action = "update" | "replace" | "remove" | "wait" | "review";
export interface Power { type: "hook" | "permission" | "mcp" | "network" | "script"; detail: string }
export interface Match { repo: string; file: string; line: number; kind: "live" | "config" | "doc" | "test" }

export interface Finding {
  id: string;
  check: "tooling" | "api" | "package" | "code" | "site" | "cloud";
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
  matches?: Match[];
  packages?: string[];
  /** Changelog entries, newest first. */
  entries?: string[];
  confidence?: "high" | "low";
  deadline?: string;
  /** What to do about it, in one sentence. */
  next?: string;
  /** For plugin updates: the exact content that was reviewed. */
  plugin?: { id: string; hash: string; installs: { scope: string; projectPath?: string }[] };
  /** For changed items: the baseline entries that accepting would replace. */
  baselineKeys?: string[];
  /** For websites: the places their pages load code from. Accepting allows exactly these. */
  scripts?: string[];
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
export interface BaselineEntry { hash: string; label: string; version?: string; powers: Power[]; files?: Record<string, string>; approved_at: string; approved_by: "first run" | "you" }
