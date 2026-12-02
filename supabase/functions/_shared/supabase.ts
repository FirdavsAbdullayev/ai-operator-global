import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-telegram-bot-api-secret-token",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function getServiceSupabase() {
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !key) {
    throw new Error(
      "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in Edge Function environment",
    );
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function verifyUserOrgRole(
  req: Request,
  organizationId: string,
  allowedRoles: string[] = ["owner", "admin", "manager", "operator", "viewer"],
): Promise<{ userId: string; role: string } | null> {
  const authHeader = req.headers.get("authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7);
  const sb = getServiceSupabase();
  const { data: userRes, error } = await sb.auth.getUser(token);
  if (error || !userRes.user) return null;

  const { data: superAdmin } = await sb
    .from("super_admins")
    .select("user_id")
    .eq("user_id", userRes.user.id)
    .maybeSingle();
  if (superAdmin) return { userId: userRes.user.id, role: "owner" };

  const { data: member } = await sb
    .from("organization_members")
    .select("role, status")
    .eq("organization_id", organizationId)
    .eq("user_id", userRes.user.id)
    .eq("status", "active")
    .maybeSingle();
  if (!member || !allowedRoles.includes(member.role)) return null;
  return { userId: userRes.user.id, role: member.role };
}
