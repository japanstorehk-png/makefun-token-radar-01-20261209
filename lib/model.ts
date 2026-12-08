// Token radar model — snapshot in, ranked board out. Node 22 stdlib only.
export interface SnapshotProtocol {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
export interface Snapshot {
  as_of: string; source: string; floor_usd: number;
  protocols: SnapshotProtocol[]; watchlist: string[];
}
export interface ModelConstants {
  base_multiple: number; growth_weight: number; growth_floor: number; growth_cap: number;
  maturity_floor: number; maturity_range: number; maturity_days: number; unknown_age_days: number;
}
export const MODEL: ModelConstants = {
  base_multiple: 0.30, growth_weight: 0.55, growth_floor: -60, growth_cap: 120,
  maturity_floor: 0.55, maturity_range: 0.45, maturity_days: 1095, unknown_age_days: 365,
};
export const MODEL_VERSION = "radar-2";
export let EARLY_ROWS = 180;
export const LIVE_ROWS = 24;

export interface BoardRow {
  rank: number; slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null; listed_at: string | null;
  gecko_id: string | null; symbol: string | null; token_status: "pre-token";
  age_days: number | null; implied_value_usd: number;
  model: { base_multiple: number; growth_pct: number; growth_multiplier: number; maturity_multiplier: number; age_days: number | null };
  farm_steps: string[];
}

export function parseSnapshot(text: string): Snapshot {
  const s = JSON.parse(text);
  if (!s || !Array.isArray(s.protocols) || !Array.isArray(s.watchlist)) throw new Error("bad snapshot");
  return s as Snapshot;
}
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id == null && p.symbol == null && p.mcap_usd == null;
}
function ageDays(listed: string | null, asOf: string): number | null {
  if (!listed) return null;
  const a = Date.parse(asOf + (asOf.length === 10 ? "T00:00:00Z" : ""));
  const b = Date.parse(listed.length === 10 ? listed + "T00:00:00Z" : listed);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / 86400000));
}
export function impliedParts(p: SnapshotProtocol, asOf: string, m: ModelConstants = MODEL) {
  const growth = Math.min(m.growth_cap, Math.max(m.growth_floor, p.change_7d ?? 0));
  const growthMult = 1 + (growth / 100) * m.growth_weight;
  const age = ageDays(p.listed_at, asOf);
  const ageUsed = age == null ? m.unknown_age_days : age;
  const maturity = m.maturity_floor + (Math.min(Math.max(ageUsed, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
  const value = Math.max(1, Math.round(p.tvl_usd * m.base_multiple * growthMult * maturity));
  return { value, growth, growthMult, maturity, age };
}
export function farmSteps(p: SnapshotProtocol): string[] {
  const chain = (p.chains && p.chains[0]) || "its primary chain";
  const cat = p.category || "DeFi";
  return [
    `Open a fresh wallet and fund only the capital you plan to farm on ${chain}. Cost: under $5 of gas for setup. Time: about 10 minutes.`,
    `Use ${p.name} (${cat}) on ${chain}: deposit or provide the core action with about $200 notional. Cost: $200 capital plus ~$8 gas. Time: 20 minutes.`,
    `Keep the position active for at least 14 days without withdrawing the principal. Cost: opportunity cost of $200. Time: 14 days hold.`,
    `Check the protocol's points or governance page weekly and record any quest completion. Cost: $0 beyond gas dust. Time: 15 minutes a week.`,
  ];
}
export function buildRadar(snapshot: Snapshot) {
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watch = new Set(snapshot.watchlist);
  const scored: BoardRow[] = [];
  const pre = snapshot.protocols.filter(isPreToken).sort((a, b) => b.tvl_usd - a.tvl_usd);
  const early = pre.filter((p) => !watch.has(p.slug)).slice(0, EARLY_ROWS);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p && isPreToken(p)) chosen.set(slug, p);
  }
  for (const p of early) chosen.set(p.slug, p);
  for (const p of chosen.values()) {
    const parts = impliedParts(p, snapshot.as_of);
    scored.push({
      rank: 0, slug: p.slug, name: p.name, category: p.category, chains: p.chains,
      tvl_usd: p.tvl_usd, change_7d: p.change_7d, mcap_usd: p.mcap_usd, listed_at: p.listed_at,
      gecko_id: p.gecko_id, symbol: p.symbol, token_status: "pre-token", age_days: parts.age,
      implied_value_usd: parts.value,
      model: { base_multiple: MODEL.base_multiple, growth_pct: parts.growth, growth_multiplier: parts.growthMult, maturity_multiplier: parts.maturity, age_days: parts.age },
      farm_steps: farmSteps(p),
    });
  }
  scored.sort((a, b) => b.implied_value_usd - a.implied_value_usd || a.slug.localeCompare(b.slug));
  scored.forEach((r, i) => { r.rank = i + 1; });
  const live = snapshot.protocols.filter((p) => !isPreToken(p)).sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0)).slice(0, LIVE_ROWS)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }));
  const radar = {
    model: MODEL, model_version: MODEL_VERSION, as_of: snapshot.as_of, floor_usd: snapshot.floor_usd,
    rows: scored.map((r) => ({
      rank: r.rank, slug: r.slug, name: r.name, category: r.category, chains: r.chains,
      tvl_usd: r.tvl_usd, change_7d: r.change_7d, mcap_usd: r.mcap_usd, listed_at: r.listed_at,
      age_days: r.age_days, implied_value_usd: r.implied_value_usd,
      growth_multiplier: r.model.growth_multiplier, maturity_multiplier: r.model.maturity_multiplier,
      farm_steps: r.farm_steps,
    })),
    live,
  };
  return { board: scored, radar };
}
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `row count ${board.length}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  if (ranks.some((r, i) => r !== i + 1)) return "ranks not 1..N";
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return "value rises with rank";
  }
  const vals = new Set(board.map((r) => r.implied_value_usd));
  if (board.length >= 2 && vals.size === 1) return "all implied values equal";
  const have = new Set(board.map((r) => r.slug));
  for (const slug of snapshot.watchlist) if (!have.has(slug)) return `missing watchlist ${slug}`;
  for (const r of board) {
    if (!r.farm_steps || r.farm_steps.length < 3 || r.farm_steps.length > 12) return `farm_steps on ${r.slug}`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `farm step length on ${r.slug}`;
    }
  }
  return null;
}
export function dataScript(radar: unknown): string {
  return `window.RADAR = ${JSON.stringify(radar)};
`;
}
