// What splitwise-share takes from outside: its environment, the database client,
// the signed-in user, and the Splitwise API. index.ts handles no keys.
// deno-lint-ignore-file no-explicit-any

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const DB_SCHEMA = Deno.env.get("DB_SCHEMA") || "disciplan";

export const openDb = (): any => createClient(SB_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { db: { schema: DB_SCHEMA } });

// The auth user id behind the request, or null when nobody is signed in.
export async function signedInUser(req: Request): Promise<string | null> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  const res = await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: SB_ANON } });
  if (!res.ok) return null;
  const user = await res.json();
  return user?.id && user?.aud === "authenticated" ? user.id : null;
}

// A Splitwise client for one member: their own connection, or for Mark the original
// shared secret. Same rule as splitwise-sync. Null when they have no connection.
export async function splitwiseFor(db: any, owner: string): Promise<((path: string, form?: URLSearchParams) => Promise<any>) | null> {
  const { data } = await db.from("splitwise_accounts").select("api_key").eq("owner", owner).limit(1);
  const key = data?.[0]?.api_key || (owner === "mark" ? Deno.env.get("SPLITWISE_API_KEY") : null);
  if (!key) return null;
  return async (path, form) => {
    const res = await fetch(`https://secure.splitwise.com/api/v3.0/${path}`, {
      method: form ? "POST" : "GET",
      headers: { Authorization: `Bearer ${key}`, ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
      body: form?.toString(),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Splitwise said ${res.status}`);
    return out;
  };
}
