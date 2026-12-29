import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { ...cors, "Content-Type": "application/json" }
});
const norm = (s: string) => String(s || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const auth = req.headers.get("Authorization") || "";
    const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } } });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "unauthorized" }, 401);
    const admin = createClient(url, service);
    const { data: profile, error: profileError } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (profileError || profile?.role !== "admin") return json({ error: "admin_only" }, 403);
    const key = Deno.env.get("CFBD_KEY");
    if (!key) return json({ error: "cfbd_not_configured" }, 503);
    const cfbdRes = await fetch("https://api.collegefootballdata.com/teams", { headers: { Authorization: "Bearer " + key, Accept: "application/json" } });
    if (!cfbdRes.ok) return json({ error: "cfbd_request_failed", status: cfbdRes.status }, 502);
    const teams = await cfbdRes.json();
    if (!Array.isArray(teams) || !teams.length) return json({ error: "cfbd_returned_no_teams" }, 502);
    const { data: schools, error: schoolError } = await admin.from("schools").select("id,name,kind,logo_url,conference,division,color_primary,color_secondary").eq("kind", "college");
    if (schoolError) throw schoolError;
    const aliases: Record<string, string> = { famu: "floridaam", olemiss: "mississippi", smu: "southernmethodist", uconn: "connecticut" };
    const byName = new Map<string, any>();
    for (const team of teams) { const k = norm(team.school); if (k) byName.set(k, team); }
    const updated: string[] = [], unmatched: string[] = [];
    for (const school of schools || []) {
      const team = byName.get(aliases[norm(school.name)] || norm(school.name));
      if (!team) { unmatched.push(school.name); continue; }
      const logo = Array.isArray(team.logos) ? team.logos.find((x: unknown) => typeof x === "string" && /^https:\/\//.test(x)) : null;
      const patch: Record<string, string> = {};
      if (logo && !school.logo_url) patch.logo_url = logo;
      if (team.conference && !school.conference) patch.conference = team.conference;
      if (team.classification && !school.division) patch.division = String(team.classification).toUpperCase();
      const color = (v: unknown) => typeof v === "string" && /^[0-9a-f]{6}$/i.test(v) ? "#" + v : null;
      if (!school.color_primary && color(team.color)) patch.color_primary = color(team.color)!;
      if (!school.color_secondary && color(team.alt_color)) patch.color_secondary = color(team.alt_color)!;
      if (Object.keys(patch).length) {
        const { error } = await admin.from("schools").update(patch).eq("id", school.id);
        if (error) throw error;
        updated.push(school.name);
      }
    }
    return json({ ok: true, updated_count: updated.length, updated, unmatched, cfbd_team_count: teams.length });
  } catch (e) { return json({ error: String((e as Error)?.message || e) }, 500); }
});