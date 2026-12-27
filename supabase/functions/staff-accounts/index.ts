// Creates staff logins and resets their passwords. Runs with the service role, so every
// request first proves that the caller manages the store being changed.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const ORIGIN = "https://walaa-admin.vercel.app";
const STAFF_DOMAIN = "staff.walaa-admin.vercel.app"; // login id only; no mail is ever sent
const cors = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const fail = (status: number, error: string) => reply(status, { error });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return fail(405, "طريقة غير مدعومة");
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: auth, error: authError } = await db.auth.getUser(token);
    if (authError || !auth.user) return fail(401, "سجّل دخولك من جديد");

    const body = await req.json().catch(() => ({}));
    const password = String(body.password ?? "");
    if (password.length < 8 || password.length > 72) return fail(400, "كلمة المرور لازم تكون 8 أحرف أو أكثر");

    const managedOrg = async (orgId: string) => {
      const { data, error } = await db.from("organization_members")
        .select("id, organizations!inner(status)")
        .eq("organization_id", orgId).eq("user_id", auth.user.id).eq("status", "active")
        .in("role", ["owner", "admin", "manager"]).eq("organizations.status", "active").maybeSingle();
      if (error) throw error;
      return !!data;
    };

    if (body.action === "create") {
      const orgId = String(body.organization_id ?? "");
      const name = String(body.name ?? "").trim();
      const phone = String(body.phone ?? "").trim();
      const branchId = body.branch_id ? String(body.branch_id) : null;
      if (!/^[0-9a-f-]{36}$/i.test(orgId) || !(await managedOrg(orgId))) return fail(403, "غير مسموح");
      if (name.length < 2 || name.length > 80) return fail(400, "اكتب اسم الموظف");
      if (!/^05[0-9]{8}$/.test(phone)) return fail(400, "رقم الجوال لازم يبدأ بـ05 ويكون 10 أرقام");
      if (branchId) {
        const { data, error } = await db.from("branches").select("id").eq("id", branchId).eq("organization_id", orgId).maybeSingle();
        if (error) throw error;
        if (!data) return fail(400, "الفرع غير موجود");
      }
      const { count, error: countError } = await db.from("organization_members")
        .select("id", { count: "exact", head: true }).eq("organization_id", orgId).eq("role", "cashier");
      if (countError) throw countError;
      if ((count ?? 0) >= 50) return fail(400, "وصلت للحد الأعلى من الموظفين");

      const { data: created, error: createError } = await db.auth.admin.createUser({
        email: `${phone}@${STAFF_DOMAIN}`, password, email_confirm: true,
        user_metadata: { full_name: name }, app_metadata: { account_type: "staff" },
      });
      if (createError) {
        if (createError.code === "email_exists" || createError.status === 422) return fail(409, "هذا الجوال مسجل لموظف من قبل");
        throw createError;
      }
      const { error: memberError } = await db.from("organization_members").insert({
        organization_id: orgId, user_id: created.user.id, role: "cashier", status: "active",
        display_name: name, phone, branch_id: branchId,
        can_redeem: body.can_redeem === true, can_view_customers: body.can_view_customers === true,
      });
      if (memberError) {
        await db.auth.admin.deleteUser(created.user.id);
        throw memberError;
      }
      return reply(200, { ok: true });
    }

    if (body.action === "reset_password") {
      const { data: member, error } = await db.from("organization_members")
        .select("organization_id, user_id, role").eq("id", String(body.member_id ?? "")).maybeSingle();
      if (error) throw error;
      if (!member || member.role !== "cashier" || !(await managedOrg(member.organization_id))) return fail(403, "غير مسموح");
      // Only touch logins this function created, never a person's own email account.
      const { data: target, error: targetError } = await db.auth.admin.getUserById(member.user_id);
      if (targetError) throw targetError;
      if (target.user.app_metadata?.account_type !== "staff") return fail(403, "غير مسموح");
      const { error: updateError } = await db.auth.admin.updateUserById(member.user_id, { password });
      if (updateError) throw updateError;
      return reply(200, { ok: true });
    }
    return fail(400, "طلب غير معروف");
  } catch (e) {
    console.error("staff-accounts", e instanceof Error ? e.message : JSON.stringify(e));
    return fail(500, "صار خطأ، حاول مرة ثانية");
  }
});
