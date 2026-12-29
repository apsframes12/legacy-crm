import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

function ageOnToday(dob: string): number {
  const [y, m, d] = dob.slice(0, 10).split("-").map(Number);
  const now = new Date();
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) age--;
  return age;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  }
  return btoa(binary);
}

async function docuseal(path: string, key: string, method = "GET", body?: unknown) {
  const response = await fetch("https://api.docuseal.com" + path, {
    method,
    headers: { "X-Auth-Token": key, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let data: any = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text.slice(0, 300) }; }
  if (!response.ok) {
    console.error("DocuSeal API error", response.status, JSON.stringify(data).slice(0, 500));
    throw new Error("DocuSeal could not create the signing request (HTTP " + response.status + ").");
  }
  return data;
}

function signingFields(isMinor: boolean) {
  const fields: any[] = [
    { name: "Company Signature", type: "signature", role: "Company", required: true, areas: [{ page: 4, x: 0.15, y: 0.725, w: 0.36, h: 0.028 }] },
    { name: "Company Date", type: "date", role: "Company", required: true, areas: [{ page: 4, x: 0.16, y: 0.782, w: 0.34, h: 0.025 }] },
    { name: "Athlete Signature", type: "signature", role: "Athlete", required: true, areas: [{ page: 4, x: 0.175, y: 0.833, w: 0.325, h: 0.025 }] },
    { name: "Athlete Date", type: "date", role: "Athlete", required: true, areas: [{ page: 4, x: 0.18, y: 0.868, w: 0.32, h: 0.025 }] },
  ];
  if (isMinor) {
    fields.push(
      { name: "Guardian Signature", type: "signature", role: "Parent/Guardian", required: true, areas: [{ page: 5, x: 0.18, y: 0.110, w: 0.32, h: 0.025 }] },
      { name: "Guardian Relationship", type: "text", role: "Parent/Guardian", required: false, areas: [{ page: 5, x: 0.23, y: 0.146, w: 0.27, h: 0.025 }] },
      { name: "Guardian Date", type: "date", role: "Parent/Guardian", required: true, areas: [{ page: 5, x: 0.18, y: 0.165, w: 0.32, h: 0.025 }] },
    );
  }
  return fields;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  try {
    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) return json({ error: "Sign in to continue." }, 401);

    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const apiKey = Deno.env.get("DOCUSEAL_KEY");
    if (!apiKey) return json({ error: "DocuSeal is not configured on the server yet." }, 503);

    const userClient = createClient(url, anon, { global: { headers: { Authorization: authHeader } } });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    const user = authData?.user;
    if (authError || !user?.id || !user.email) return json({ error: "Your session expired. Sign in again." }, 401);

    const admin = createClient(url, service);
    const { data: profile } = await admin.from("profiles").select("role,full_name").eq("id", user.id).maybeSingle();
    if (profile?.role !== "athlete") return json({ error: "This signing page is only available to the athlete assigned to the contract." }, 403);

    const { data: login } = await admin.from("athlete_logins").select("athlete_id").eq("user_id", user.id).maybeSingle();
    if (!login?.athlete_id) return json({ error: "Your athlete account is not linked to an athlete record." }, 403);

    const body = await req.json().catch(() => ({}));
    const contractId = String(body.portal_contract_id || "");
    if (!contractId) return json({ error: "Missing contract." }, 400);

    const { data: contract, error: contractError } = await admin.from("portal_contracts")
      .select("id,athlete_id,title,file_path,published,created_by,docuseal_adult_template_id,docuseal_minor_template_id,docuseal_submission_id,docuseal_athlete_embed_src,signing_status")
      .eq("id", contractId).eq("athlete_id", login.athlete_id).eq("published", true).maybeSingle();
    if (contractError || !contract) return json({ error: "This contract is not available for signing." }, 404);
    if (contract.signing_status === "completed") return json({ status: "completed", message: "This agreement has been fully signed and filed." });

    const [{ data: athlete }, { data: privateInfo }] = await Promise.all([
      admin.from("athletes").select("id,first_name,last_name,preferred_name,is_minor").eq("id", login.athlete_id).single(),
      admin.from("athlete_private").select("date_of_birth,guardian_name,guardian_email").eq("athlete_id", login.athlete_id).maybeSingle(),
    ]);
    if (!athlete) return json({ error: "Athlete record not found." }, 404);

    let isMinor: boolean | null = null;
    if (privateInfo?.date_of_birth) isMinor = ageOnToday(privateInfo.date_of_birth) < 18;
    else if (typeof athlete.is_minor === "boolean") isMinor = athlete.is_minor;
    if (isMinor === null) return json({ error: "Your date of birth must be entered in your athlete profile before this agreement can be signed." }, 409);
    if (isMinor && !String(privateInfo?.guardian_email || "").trim()) {
      return json({ error: "A parent or guardian email must be added to your athlete profile before signing. Please contact your Legacy representative." }, 409);
    }

    const { data: company } = await admin.from("profiles").select("full_name,email,role")
      .ilike("full_name", "Chris Rogers").in("role", ["admin", "agent"]).not("email", "is", null).limit(1).maybeSingle();
    if (!company?.email) return json({ error: "Chris Rogers needs an active Legacy CRM profile with his signing email before this agreement can be sent." }, 409);

    const athleteName = profile.full_name || user.user_metadata?.full_name || [athlete.first_name, athlete.last_name].filter(Boolean).join(" ");
    const guardianName = String(privateInfo?.guardian_name || "Parent/Guardian");
    const externalId = "lsa-portal-contract-" + contract.id + (isMinor ? "-minor" : "-adult");

    if (contract.docuseal_submission_id && contract.signing_status === "pending") {
      const existing = await docuseal("/submissions/" + contract.docuseal_submission_id, apiKey);
      const athleteSigner = (existing.submitters || []).find((s: any) => s.external_id === "athlete:" + athlete.id);
      if (athleteSigner?.status === "completed") {
        await admin.from("portal_contracts").update({ docuseal_athlete_embed_src: null, signing_error: null }).eq("id", contract.id);
        return json({ status: "awaiting", message: isMinor
          ? "Your signature is complete. Your parent or guardian will be invited next, followed by Chris Rogers."
          : "Your signature is complete. Chris Rogers will countersign next." });
      }
      if (existing.status === "completed") {
        return json({ status: "awaiting_final", message: "All signatures are complete. Legacy is filing the signed PDF now." });
      }
      if (existing.status === "expired" || existing.status === "declined") {
        await admin.from("portal_contracts").update({ signing_status: existing.status, docuseal_athlete_embed_src: null }).eq("id", contract.id);
      } else if (contract.docuseal_athlete_embed_src) {
        return json({ status: "ready", embed_src: contract.docuseal_athlete_embed_src });
      }
    }

    let templateId = isMinor ? contract.docuseal_minor_template_id : contract.docuseal_adult_template_id;
    if (!templateId) {
      const { data: pdf, error: pdfError } = await admin.storage.from("athlete-files").download(contract.file_path);
      if (pdfError || !pdf) return json({ error: "The original contract PDF could not be opened." }, 422);
      const bytes = new Uint8Array(await pdf.arrayBuffer());
      if (bytes.byteLength < 100 || bytes.byteLength > 20_000_000 || new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") {
        return json({ error: "The contract PDF is empty, invalid, or too large to send for signing." }, 413);
      }
      // These signature coordinates were mapped against the exact five-page LSA NIL agreement
      // supplied for this CRM. Do not place signatures on an unrelated PDF.
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      const pdfHash = Array.from(digest).map(x => x.toString(16).padStart(2, "0")).join("");
      if (pdfHash !== "eeed98a6c49d206c84dbccf6cae5431c418296a18caa6ba7ee23330e235df981") {
        return json({ error: "This PDF is not the exact LSA NIL agreement used to map the signature fields. Ask an admin to map this document before sending it for signing." }, 409);
      }
      const template = await docuseal("/templates/pdf", apiKey, "POST", {
        name: contract.title + (isMinor ? " — Minor signing" : " — Adult signing"),
        external_id: externalId,
        shared_link: false,
        documents: [{ name: contract.title + ".pdf", file: toBase64(bytes) }],
        fields: signingFields(isMinor),
      });
      templateId = template.id;
      if (!templateId) throw new Error("DocuSeal did not return a template ID.");
      const patch = isMinor ? { docuseal_minor_template_id: templateId } : { docuseal_adult_template_id: templateId };
      const { error: saveTemplateError } = await admin.from("portal_contracts").update(patch).eq("id", contract.id);
      if (saveTemplateError) throw new Error("The DocuSeal template was created but could not be saved to the CRM.");
    }

    const submitters: any[] = [
      { role: "Athlete", name: athleteName, email: user.email, external_id: "athlete:" + athlete.id, send_email: false,
        values: {} },
    ];
    if (isMinor) {
      submitters.push({ role: "Parent/Guardian", name: guardianName, email: String(privateInfo.guardian_email).trim(),
        external_id: "guardian:" + athlete.id, send_email: true,
        values: { "Guardian Relationship": "Parent/Guardian" } });
    }
    submitters.push({ role: "Company", name: company.full_name || "Chris Rogers", email: company.email,
      external_id: "company:chris-rogers", send_email: true });

    const submission = await docuseal("/submissions", apiKey, "POST", {
      template_id: templateId,
      name: contract.title + " — " + athleteName,
      order: "preserved",
      send_email: true,
      submitters,
    });
    const athleteSubmitter = (submission.submitters || []).find((s: any) => s.external_id === "athlete:" + athlete.id);
    if (!submission.id || !athleteSubmitter?.embed_src) throw new Error("DocuSeal did not return the athlete's embedded signing link.");

    const { error: saveError } = await admin.from("portal_contracts").update({
      docuseal_submission_id: submission.id,
      docuseal_athlete_embed_src: athleteSubmitter.embed_src,
      signing_status: "pending",
      signing_error: null,
      signed_at: null,
    }).eq("id", contract.id);
    if (saveError) throw new Error("The signing request was created but could not be saved to the CRM.");

    return json({ status: "ready", embed_src: athleteSubmitter.embed_src });
  } catch (error) {
    console.error("docuseal-start-signing", String(error).slice(0, 500));
    return json({ error: String((error as Error)?.message || "Unable to start signing.").slice(0, 260) }, 502);
  }
});
