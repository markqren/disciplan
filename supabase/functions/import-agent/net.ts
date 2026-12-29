// Everything the import agent takes from outside: its environment, the database
// client, the Anthropic API, and the token and cost accounting for the run log.
// Kept apart from index.ts so the rest of the function handles no keys.
// deno-lint-ignore-file no-explicit-any

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const DB_SCHEMA = Deno.env.get("DB_SCHEMA") || "disciplan";
const ANTHROPIC_KEY = Deno.env.get("ANTHROPIC_API_KEY") || "";

export const openDb = (): any => createClient(SB_URL, SB_SERVICE_KEY, { db: { schema: DB_SCHEMA } });

// POST when there is a body, GET otherwise. path is relative to /v1/.
export function anthropic(path: string, body?: unknown): Promise<Response> {
  if (!ANTHROPIC_KEY) throw new Error("ANTHROPIC_API_KEY is not set.");
  return fetch(`https://api.anthropic.com/v1/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "x-api-key": ANTHROPIC_KEY, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// The model to use: preferences key "import_agent_model" when set, so upgrades are a
// choice, otherwise the newest Sonnet.
const MODEL_FALLBACK = "claude-sonnet-4-6";
export async function resolveModel(db: any): Promise<string> {
  const { data } = await db.from("preferences").select("value").eq("key", "import_agent_model").limit(1);
  const pinned = data?.[0]?.value;
  if (typeof pinned === "string" && pinned.trim()) return pinned.trim();
  try {
    const res = await anthropic("models?limit=1000");
    if (!res.ok) throw new Error(`http_${res.status}`);
    const list = ((await res.json()).data || []) as { id: string; created_at: string }[];
    const newest = list.filter(m => m.id.startsWith("claude-sonnet-")).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
    return newest?.id || MODEL_FALLBACK;
  } catch (e) {
    console.error("Model lookup failed:", (e as Error).message);
    return MODEL_FALLBACK;
  }
}

// US$ per million tokens (input, output), by model family. An estimate for the run
// log: check it against the Anthropic bill before relying on it.
const PRICES: Record<string, [number, number]> = { opus: [15, 75], sonnet: [3, 15], haiku: [1, 5] };

export interface Usage { input: number; output: number; cacheWrite: number; cacheRead: number }
export const newUsage = (): Usage => ({ input: 0, output: 0, cacheWrite: 0, cacheRead: 0 });

// Cached input is reported apart from fresh input: writes bill at 1.25x, reads at 0.1x.
export function addUsage(u: Usage, api: any): void {
  u.input += api?.input_tokens || 0;
  u.output += api?.output_tokens || 0;
  u.cacheWrite += api?.cache_creation_input_tokens || 0;
  u.cacheRead += api?.cache_read_input_tokens || 0;
}

export function estimateCost(model: string, u: Usage): number {
  const [pin, pout] = PRICES[Object.keys(PRICES).find(f => model.includes(f)) || "sonnet"];
  return Math.round(((u.input + u.cacheWrite * 1.25 + u.cacheRead * 0.1) * pin + u.output * pout) / 1e6 * 1e5) / 1e5;
}

// The run-log columns for one run's usage.
export function usageColumns(model: string, u: Usage) {
  return {
    input_tokens: u.input, output_tokens: u.output, cache_write_tokens: u.cacheWrite, cache_read_tokens: u.cacheRead,
    cost_usd: estimateCost(model, u),
  };
}
