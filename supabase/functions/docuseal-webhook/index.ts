import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes).map(x => x.toString(16).padStart(2, "0")).join("");
}

async function verifySignature(header: string | null, rawBody: string, secret: string): Promise<boolean> {
  if (!header) return false;
  const [timestamp, signature] = header.split(".", 2);
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds) || !signature || Math.abs(Date.now() / 1000 - seconds) > 300) return false;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const signed = new TextEncoder().encode(timestamp + "." + rawBody);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, signed));
  return safeEqual(toHex(digest), signature.toLowerCase());
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  }
  return btoa(binary);
}

function slug(s: string): string {
  return String(s || "contract").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70) || "contract";
}

function esc(s: string): string {
  return String(s || "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const secret = Deno.env.get("DOCUSEAL_WEBHOOK_SECRET");
  if (!secret) return json({ error: "Webhook secret is not configured." }, 503);

  const rawBody = await req.text();
  if (!(await verifySignature(req.headers.get("X-Docuseal-Signature"), rawBody, secret))) {
    return json({ error: "Invalid webhook signature." }, 401);
  }

  try {
    const payload = JSON.parse(rawBody);
    const eventType = String(payload.event_type || "");
    const submissionId = payload.data?.id;
    if (!submissionId) return json({ received: true, ignored: "missing_submission_id" });
    if (!["submission.completed", "submission.expired", "submission.archived"].includes(eventType)) {
      return json({ received: true, ignored: eventType || "unknown_event" });
    }

    const url = Deno.env.get("SUPABASE_URL")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(url, service);
    const { data: portal, error: portalError } = await admin.from("portal_contracts")
      .select("id,athlete_id,title,created_by,docuseal_submission_id,signing_status")
      .eq("docuseal_submission_id", Number(submissionId)).maybeSingle();
    if (portalError) throw portalError;
    if (!portal) return json({ received: true, ignored: "submission_not_linked_to_crm" });

    if (eventType === "submission.expired" || eventType === "submission.archived") {
      if (portal.signing_status !== "completed") {
        await admin.from("portal_contracts").update({
          signing_status: "expired",
          docuseal_athlete_embed_src: null,
          signing_error: null,
        }).eq("id", portal.id);
      }
      return json({ received: true, status: "expired" });
    }

    const { data: athlete } = await admin.from("athletes")
      .select("first_name,last_name,preferred_name").eq("id", portal.athlete_id).maybeSingle();
    const athleteName = athlete ? [athlete.preferred_name || athlete.first_name, athlete.last_name].filter(Boolean).join(" ") : "Athlete";
    const submissionKey = String(submissionId);

    let { data: signedContract, error: findError } = await admin.from("contracts")
      .select("id,file_path,admin_email_sent_at,admin_email_error")
      .eq("esign_provider", "DocuSeal").eq("esign_envelope_id", submissionKey).maybeSingle();
    if (findError) throw findError;

    const apiKey = Deno.env.get("DOCUSEAL_KEY");
    if (!apiKey) throw new Error("DOCUSEAL_KEY is missing from Supabase secrets.");

    if (!signedContract) {
      const documentUrl = (payload.data?.documents || []).find((d: any) => typeof d.url === "string" && d.url.startsWith("https://"))?.url
        || (typeof payload.data?.combined_document_url === "string" ? payload.data.combined_document_url : null);
      if (!documentUrl) throw new Error("DocuSeal completion event did not include a signed PDF URL.");

      const pdfResponse = await fetch(documentUrl);
      if (!pdfResponse.ok) throw new Error("Could not download the completed PDF from DocuSeal.");
      const pdfBytes = new Uint8Array(await pdfResponse.arrayBuffer());
      const contentType = pdfResponse.headers.get("content-type") || "";
      if (pdfBytes.byteLength < 100 || pdfBytes.byteLength > 25_000_000 || (contentType && !contentType.toLowerCase().includes("pdf"))) {
        throw new Error("DocuSeal returned an invalid or oversized signed PDF.");
      }

      const path = "contracts/" + portal.athlete_id + "/docuseal-" + submissionKey + "-" + slug(portal.title) + "-signed.pdf";
      const { error: uploadError } = await admin.storage.from("athlete-files").upload(path, pdfBytes, {
        contentType: "application/pdf", upsert: true,
      });
      if (uploadError) throw uploadError;

      const { data: inserted, error: insertError } = await admin.from("contracts").insert({
        athlete_id: portal.athlete_id,
        portal_contract_id: portal.id,
        title: portal.title + " — Signed",
        kind: "agency",
        counterparty: "Legacy Sports Advisors, LLC",
        status: "signed",
        signed_on: new Date(payload.data?.completed_at || payload.timestamp || Date.now()).toISOString().slice(0, 10),
        file_path: path,
        esign_provider: "DocuSeal",
        esign_envelope_id: submissionKey,
        notes: "Fully signed through the athlete portal. The original uploaded PDF remains unchanged.",
        created_by: portal.created_by || null,
      }).select("id,file_path,admin_email_sent_at,admin_email_error").single();

      if (insertError && insertError.code !== "23505") throw insertError;
      if (insertError?.code === "23505") {
        const again = await admin.from("contracts").select("id,file_path,admin_email_sent_at,admin_email_error")
          .eq("esign_provider", "DocuSeal").eq("esign_envelope_id", submissionKey).single();
        if (again.error) throw again.error;
        signedContract = again.data;
      } else {
        signedContract = inserted;
      }
    }

    await admin.from("portal_contracts").update({
      signing_status: "completed",
      signed_at: payload.data?.completed_at || new Date().toISOString(),
      docuseal_athlete_embed_src: null,
      signing_error: null,
    }).eq("id", portal.id);

    if (signedContract.admin_email_sent_at) return json({ received: true, status: "completed", email: "already_sent" });

    const resendKey = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("RESEND_FROM_EMAIL");
    if (!resendKey || !from) {
      const message = !resendKey ? "RESEND_API_KEY is missing." : "RESEND_FROM_EMAIL is missing. Add a verified sender address to Supabase secrets.";
      await admin.from("contracts").update({ admin_email_error: message }).eq("id", signedContract.id);
      return json({ error: message, signed_pdf_saved: true }, 503);
    }

    const { data: admins, error: adminsError } = await admin.from("profiles").select("email").eq("role", "admin").not("email", "is", null);
    if (adminsError) throw adminsError;
    const recipients = (admins || []).map((x: any) => String(x.email || "").trim()).filter((x: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
    if (!recipients.length) {
      const message = "No admin email addresses are configured in CRM profiles.";
      await admin.from("contracts").update({ admin_email_error: message }).eq("id", signedContract.id);
      return json({ error: message, signed_pdf_saved: true }, 503);
    }

    const { data: pdfBlob, error: downloadError } = await admin.storage.from("athlete-files").download(signedContract.file_path);
    if (downloadError || !pdfBlob) throw downloadError || new Error("Signed PDF could not be loaded from the contract vault.");
    const attachment = toBase64(new Uint8Array(await pdfBlob.arrayBuffer()));
    const title = portal.title + " — Signed";
    const html = `<p>The agreement has been fully signed by ${esc(athleteName)}, the parent/guardian when required, and Chris Rogers.</p><p><strong>${esc(title)}</strong> is now saved in the Legacy CRM Contract Vault. The signed PDF is attached.</p>`;

    const emailResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + resendKey,
        "Content-Type": "application/json",
        "Idempotency-Key": "docuseal-" + submissionKey + "-admin-contract-notice",
      },
      body: JSON.stringify({
        from,
        to: recipients,
        subject: "[LSA] Signed contract completed — " + athleteName,
        html,
        attachments: [{ filename: slug(title) + ".pdf", content: attachment }],
      }),
    });
    const emailText = await emailResponse.text();
    if (!emailResponse.ok) {
      const message = "Resend failed (" + emailResponse.status + "): " + emailText.slice(0, 400);
      await admin.from("contracts").update({ admin_email_error: message }).eq("id", signedContract.id);
      return json({ error: "Signed PDF saved, but the admin email could not be sent.", detail: message }, 503);
    }

    const { error: sentUpdateError } = await admin.from("contracts")
      .update({ admin_email_sent_at: new Date().toISOString(), admin_email_error: null }).eq("id", signedContract.id);
    if (sentUpdateError) throw sentUpdateError;

    return json({ received: true, status: "completed", email: "sent", recipients: recipients.length });
  } catch (error) {
    console.error("docuseal-webhook", String((error as Error)?.message || error).slice(0, 500));
    return json({ error: String((error as Error)?.message || "Webhook processing failed").slice(0, 300) }, 503);
  }
});
