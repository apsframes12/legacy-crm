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
const toBase64 = (bytes: Uint8Array) => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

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
    const { data: caller } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (caller?.role !== "admin") return json({ error: "admin_only" }, 403);
    const { contract_id, signed_file_path } = await req.json();
    if (!contract_id || !signed_file_path) return json({ error: "missing_contract_or_file" }, 400);
    const { data: contract, error: contractError } = await admin.from("contracts").select("id,title,athlete_id,signed_file_path").eq("id", contract_id).maybeSingle();
    if (contractError || !contract || contract.signed_file_path !== signed_file_path) return json({ error: "contract_or_file_not_found" }, 404);
    const [{ data: athlete }, { data: admins }, { data: file, error: fileError }] = await Promise.all([
      admin.from("athletes").select("first_name,last_name").eq("id", contract.athlete_id).maybeSingle(),
      admin.from("profiles").select("email").eq("role", "admin"),
      admin.storage.from("athlete-files").download(signed_file_path)
    ]);
    if (fileError || !file) return json({ error: "signed_pdf_unavailable" }, 404);
    const recipients = (admins || []).map((p: any) => p.email).filter((x: unknown) => typeof x === "string" && x.includes("@"));
    if (!recipients.length) return json({ error: "no_admin_email_addresses" }, 400);
    const resendKey = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("RESEND_FROM_EMAIL");
    if (!resendKey || !from) return json({ error: "resend_not_configured" }, 503);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const name = [athlete?.first_name, athlete?.last_name].filter(Boolean).join(" ") || "Athlete";
    const attachmentName = (String(contract.title || "Signed contract").replace(/[^a-z0-9 _-]/gi, "").trim() || "Signed contract") + " - signed.pdf";
    const emailRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + resendKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        from, to: recipients, subject: "Signed contract received — " + name,
        text: "The signed contract for " + name + " has been uploaded to the Legacy Contract Vault. The signed PDF is attached.",
        attachments: [{ filename: attachmentName, content: toBase64(bytes) }]
      })
    });
    const result = await emailRes.json().catch(() => ({}));
    if (!emailRes.ok) return json({ error: "resend_send_failed", details: result?.message || result?.error || emailRes.status }, 502);
    return json({ ok: true, sent_to: recipients.length, email_id: result?.id || null });
  } catch (e) { return json({ error: String((e as Error)?.message || e) }, 500); }
});