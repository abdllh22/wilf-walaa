// Sends the "we miss you" notification to customers absent for 30 days.
// Deployed with verify_jwt = false: "public_key" is public, "run" needs the cron secret kept in the database.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const SITE = "https://walaa-admin.vercel.app";
const cors = { "Access-Control-Allow-Origin": SITE, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

async function call(name: string, args: Record<string, unknown> = {}) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data;
}

async function keys() {
  let row = (await call("push_keys"))[0];
  if (!row.vapid_public) {
    const made = webpush.generateVAPIDKeys();
    row = (await call("push_keys", { p_public: made.publicKey, p_private: made.privateKey }))[0];
  }
  return row as { vapid_public: string; vapid_private: string; cron_secret: string };
}

type Sub = { id: string; endpoint: string; p256dh: string; auth: string };
type Reminder = { reminder_id: string; store_name: string; message: string; join_code: string; subscriptions: Sub[] };

async function send(sub: Sub, payload: string, k: Awaited<ReturnType<typeof keys>>): Promise<"sent" | "gone" | "failed"> {
  try {
    const r = webpush.generateRequestDetails({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload,
      { TTL: 86400, vapidDetails: { subject: SITE, publicKey: k.vapid_public, privateKey: k.vapid_private } });
    const headers = new Headers(r.headers as Record<string, string>);
    headers.delete("content-length");
    const res = await fetch(sub.endpoint, { method: "POST", headers, body: new Uint8Array(r.body!), redirect: "manual", signal: AbortSignal.timeout(10000) });
    await res.body?.cancel();
    if (res.ok) return "sent";
    console.error("push refused", new URL(sub.endpoint).host, res.status);
    return res.status === 404 || res.status === 410 ? "gone" : "failed";
  } catch (e) {
    console.error("push error", (e as Error).message);
    return "failed";
  }
}

async function remind(r: Reminder, k: Awaited<ReturnType<typeof keys>>) {
  const payload = JSON.stringify({ title: r.store_name, body: r.message, code: r.join_code });
  const results = await Promise.all(r.subscriptions.map((s) => send(s, payload, k)));
  const sent = results.includes("sent");
  await call("finish_absent_reminder", { p_id: r.reminder_id, p_sent: sent, p_gone: r.subscriptions.filter((_, i) => results[i] === "gone").map((s) => s.id) });
  return sent;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "method" }, 405);
  try {
    const { action } = await req.json().catch(() => ({}));
    const k = await keys();
    if (action === "public_key") return reply({ key: k.vapid_public });
    if (action !== "run") return reply({ error: "unknown action" }, 400);
    if (req.headers.get("x-cron-secret") !== k.cron_secret) return reply({ error: "not allowed" }, 401);
    const due = (await call("claim_absent_reminders", { p_limit: 100 })) as Reminder[];
    let sent = 0;
    for (let i = 0; i < due.length; i += 20) {
      const done = await Promise.allSettled(due.slice(i, i + 20).map((r) => remind(r, k)));
      sent += done.filter((d) => d.status === "fulfilled" && d.value).length;
    }
    return reply({ due: due.length, sent });
  } catch (e) {
    console.error((e as Error).message);
    return reply({ error: "server" }, 500);
  }
});
