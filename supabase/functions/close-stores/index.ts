// Deletes stores whose owner cancelled and whose 30 days have passed. Called once a day by the database.
// Deployed with verify_jwt = false: every request needs the cron secret kept in the database.
import { createClient } from "npm:@supabase/supabase-js@2";

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

async function call(name: string, args: Record<string, unknown> = {}) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply({ error: "method" }, 405);
  try {
    const secret = (await call("push_keys"))[0]?.cron_secret;
    if (!secret || req.headers.get("x-cron-secret") !== secret) return reply({ error: "not allowed" }, 401);
    let deleted = 0, failed = 0;
    for (const org of (await call("due_store_closings")) as string[]) {
      try {
        // purge_store checks the date again, so a store that renewed meanwhile stays.
        if (await call("purge_store", { p_org: org })) deleted++;
      } catch (e) {
        failed++;
        console.error("close-stores", org, (e as Error).message);
      }
    }
    // Logo files of every deleted store, including those the general manager deleted.
    for (const org of (await call("closed_store_files")) as string[]) {
      try {
        const logos = db.storage.from("card-logos");
        const { data: files, error } = await logos.list(org, { limit: 1000 });
        if (error) throw error;
        if (files?.length) {
          const { error: gone } = await logos.remove(files.map((f) => `${org}/${f.name}`));
          if (gone) throw gone;
        }
        await call("closed_store_files", { p_done: org });
      } catch (e) {
        failed++;
        console.error("close-stores files", org, (e as Error).message);
      }
    }
    return reply({ deleted, failed });
  } catch (e) {
    console.error("close-stores", (e as Error).message);
    return reply({ error: "server" }, 500);
  }
});
