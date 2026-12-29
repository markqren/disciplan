// Everything inbound-email takes from outside: its environment, the database client,
// the Anthropic and Postmark APIs, and the webhook check. Kept apart from index.ts so
// the rest of the function handles no keys.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const WEBHOOK_SECRET = Deno.env.get("INBOUND_EMAIL_SECRET");
const ANTHROPIC_KEY = Deno.env.get("ANTHROPIC_API_KEY");
const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// PostgREST schema. Defaults to "disciplan" (where all tables live since the
// 20260513000003_disciplan_schema.sql migration). A missing DB_SCHEMA secret
// must NOT silently fall back to "public": that table no longer exists there
// and every insert would 500, dropping inbound emails. Override only if needed.
const DB_SCHEMA = Deno.env.get("DB_SCHEMA") || "disciplan";

export type Db = ReturnType<typeof createClient>;

// Service role: bypasses RLS.
export const openDb = (): Db => createClient(SB_URL, SB_SERVICE_KEY, { db: { schema: DB_SCHEMA } });

export const HAS_AI = Boolean(ANTHROPIC_KEY);

// ANTHROPIC_SONNET_MODEL / ANTHROPIC_HAIKU_MODEL pin a model id.
export const pinnedModel = (family: string): string | undefined => Deno.env.get(`ANTHROPIC_${family.toUpperCase()}_MODEL`);

// POST when init carries a body, GET otherwise. path is relative to /v1/.
export function anthropic(path: string, init?: { body: string }): Promise<Response> {
  return fetch(`https://api.anthropic.com/v1/${path}`, {
    method: init ? "POST" : "GET",
    headers: { "x-api-key": ANTHROPIC_KEY || "", "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
    body: init?.body,
  });
}

// The secret Postmark was given, from a header, Basic auth, or ?key= on the webhook URL.
function webhookSecret(req: Request): string {
  const header = req.headers.get("X-Webhook-Secret");
  if (header) return header;
  const basic = (req.headers.get("Authorization") || "").match(/^Basic\s+(.+)$/i);
  if (basic) { try { return atob(basic[1]).split(":").slice(1).join(":"); } catch { return basic[1]; } }
  try { return new URL(req.url).searchParams.get("key") || ""; } catch { return ""; }
}

// A wrong secret is always refused. A missing one is refused once
// INBOUND_EMAIL_REQUIRE_SECRET is "true" (set it after Postmark's webhook URL carries the secret).
export function webhookAllowed(req: Request): boolean {
  if (!WEBHOOK_SECRET) return true;
  const given = webhookSecret(req);
  return given ? given === WEBHOOK_SECRET : Deno.env.get("INBOUND_EMAIL_REQUIRE_SECRET") !== "true";
}

// The address replies are sent from, or "" when Postmark sending is not set up.
export const postmarkFrom = (): string =>
  Deno.env.get("POSTMARK_SERVER_TOKEN") ? (Deno.env.get("POSTMARK_FROM_EMAIL") || "") : "";

export function postmarkSend(email: unknown): Promise<Response> {
  return fetch("https://api.postmarkapp.com/email", {
    method: "POST",
    headers: { "X-Postmark-Server-Token": Deno.env.get("POSTMARK_SERVER_TOKEN") || "", "Content-Type": "application/json" },
    body: JSON.stringify(email),
  });
}
