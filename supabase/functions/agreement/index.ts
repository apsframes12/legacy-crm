// LSA agreement signing, built into Legacy ARM (free, no third-party signing service).
// Public page actions (called with the project's public anon key): template, submit, setup_template.
// Team actions (called with a signed-in ARM user's session): file, countersign.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const TEMPLATE_ID = "lsa-nil-v1";
const TEMPLATE_SHA = "eeed98a6c49d206c84dbccf6cae5431c418296a18caa6ba7ee23330e235df981";
const ARM_URL = "https://apsframes12.github.io/legacy-crm/#agreements";
const BUCKET = "athlete-files";

const b64 = (bytes: Uint8Array) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const sha = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).map(x => x.toString(16).padStart(2, "0")).join("");
const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const ascii = (s: string) => s.normalize("NFKD").replace(/[^\x20-\x7e]/g, "");
const longDate = (d: Date) => d.toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric", year: "numeric" });

function pngFrom(dataUrl: unknown): Uint8Array | null {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!m) return null;
  const bytes = unb64(m[1]);
  if (bytes.length < 200 || bytes.length > 400_000) return null;
  if (bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return null;
  return bytes;
}

const H = 792;
const at = (x0: number, x1: number, bottom: number) => ({ x: x0 + 2, y: H - bottom + 2.5, w: x1 - x0 - 4 });
const F = {
  effective: { p: 0, ...at(375.0, 454.5, 233.4) },
  name1: { p: 0, ...at(72.0, 249.3, 262.5) },
  address: { p: 0, ...at(72.0, 316.5, 277.0) },
  companySig: { p: 3, ...at(90.9, 304.9, 586.0) },
  companyDate: { p: 3, ...at(101.3, 303.1, 629.6) },
  athleteSig: { p: 3, ...at(125.2, 302.5, 670.7) },
  athleteName: { p: 3, ...at(107.4, 309.2, 685.2) },
  athleteDate: { p: 3, ...at(101.3, 303.1, 699.8) },
  guardianSig: { p: 4, ...at(125.2, 302.5, 99.2) },
  guardianName: { p: 4, ...at(107.4, 309.2, 113.7) },
  guardianRel: { p: 4, ...at(138.6, 303.7, 128.3) },
  guardianDate: { p: 4, ...at(101.3, 303.1, 142.8) },
};
async function writeText(doc: PDFDocument, f: { p: number; x: number; y: number; w: number }, text: string) {
  const font = await doc.embedFont(StandardFonts.Helvetica), page = doc.getPage(f.p);
  let size = 10.5; const t = ascii(text);
  while (size > 6 && font.widthOfTextAtSize(t, size) > f.w) size -= 0.5;
  page.drawText(t, { x: f.x, y: f.y, size, font, color: rgb(0.05, 0.1, 0.35) });
}
async function drawSig(doc: PDFDocument, f: { p: number; x: number; y: number; w: number }, png: Uint8Array) {
  const img = await doc.embedPng(png), page = doc.getPage(f.p);
  const hMax = 30, scale = Math.min(f.w / img.width, hMax / img.height);
  page.drawImage(img, { x: f.x, y: f.y - 3, width: img.width * scale, height: img.height * scale });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!, service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, service);
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");

    if (action === "setup_template") {
      const { data: have } = await admin.from("agreement_templates").select("id").eq("id", TEMPLATE_ID).maybeSingle();
      if (have) return json({ ok: true, already: true });
      const bytes = unb64(String(body.pdf || ""));
      if (bytes.length > 2_000_000 || (await sha(bytes)) !== TEMPLATE_SHA) return json({ error: "That isn't the LSA agreement." }, 400);
      const { error } = await admin.from("agreement_templates").insert({ id: TEMPLATE_ID, title: "LSA NIL Management Agreement", pdf: "\\x" + Array.from(bytes).map(x => x.toString(16).padStart(2, "0")).join(""), sha256: TEMPLATE_SHA });
      if (error) throw error;
      return json({ ok: true });
    }

    const loadTemplate = async () => {
      const { data, error } = await admin.from("agreement_templates").select("pdf").eq("id", TEMPLATE_ID).maybeSingle();
      if (error || !data) throw new Error("The agreement isn't loaded yet.");
      const hex = String(data.pdf).replace(/^\\x/, "");
      return Uint8Array.from(hex.match(/../g)!.map(h => parseInt(h, 16)));
    };

    if (action === "template") {
      const bytes = await loadTemplate();
      return json({ title: "LSA NIL Management Agreement", pdf: b64(bytes) });
    }

    if (action === "submit") {
      if (body.consent !== true) return json({ error: "Please agree to sign electronically." }, 400);
      const name = clean(body.name, 120), email = clean(body.email, 200).toLowerCase(), phone = clean(body.phone, 40);
      const address = clean(body.address, 250), school = clean(body.school, 120);
      const minor = body.is_minor === true, gName = clean(body.guardian_name, 120), gRel = clean(body.guardian_relationship, 60);
      if (name.length < 2 || !/\s/.test(name)) return json({ error: "Add your full name." }, 400);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Add a valid email." }, 400);
      if (address.length < 5) return json({ error: "Add your home address." }, 400);
      const sig = pngFrom(body.signature);
      if (!sig) return json({ error: "Draw your signature in the box." }, 400);
      const gSig = minor ? pngFrom(body.guardian_signature) : null;
      if (minor && (!gName || !gRel || !gSig)) return json({ error: "A parent or guardian needs to add their name, relationship and signature." }, 400);

      const hourAgo = new Date(Date.now() - 3600e3).toISOString(), dayAgo = new Date(Date.now() - 86400e3).toISOString();
      const [{ count: lastHour }, { count: sameEmail }] = await Promise.all([
        admin.from("signed_agreements").select("id", { count: "exact", head: true }).gte("created_at", hourAgo),
        admin.from("signed_agreements").select("id", { count: "exact", head: true }).eq("athlete_email", email).gte("created_at", dayAgo),
      ]);
      if ((lastHour ?? 0) >= 20 || (sameEmail ?? 0) >= 3) return json({ error: "Too many signatures just now. Please try again later." }, 429);

      const now = new Date(), today = longDate(now);
      const doc = await PDFDocument.load(await loadTemplate());
      await writeText(doc, F.effective, today);
      await writeText(doc, F.name1, name);
      await writeText(doc, F.address, address);
      await drawSig(doc, F.athleteSig, sig);
      await writeText(doc, F.athleteName, name);
      await writeText(doc, F.athleteDate, today);
      if (minor && gSig) { await drawSig(doc, F.guardianSig, gSig); await writeText(doc, F.guardianName, gName); await writeText(doc, F.guardianRel, gRel); await writeText(doc, F.guardianDate, today); }
      const out = await doc.save(), hash = await sha(out);

      const id = crypto.randomUUID(), path = "agreements/" + id + "-athlete-signed.pdf";
      const up = await admin.storage.from(BUCKET).upload(path, out, { contentType: "application/pdf", upsert: false });
      if (up.error) throw up.error;
      const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 64) || null;
      const { error: insErr } = await admin.from("signed_agreements").insert({
        id, template_id: TEMPLATE_ID, athlete_name: name, athlete_email: email, athlete_phone: phone || null, athlete_address: address, athlete_school: school || null,
        is_minor: minor, guardian_name: minor ? gName : null, guardian_relationship: minor ? gRel : null, athlete_signed_at: now.toISOString(),
        athlete_ip: ip, athlete_user_agent: clean(req.headers.get("user-agent"), 300) || null, athlete_pdf_path: path, athlete_pdf_sha256: hash,
      });
      if (insErr) { await admin.storage.from(BUCKET).remove([path]); throw insErr; }

      let notified = false, note: string | null = null;
      const { data: chris } = await admin.from("profiles").select("email,full_name").ilike("full_name", "chris rogers").in("role", ["admin", "agent", "intern"]).not("email", "is", null).limit(1).maybeSingle();
      const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("RESEND_FROM_EMAIL");
      if (!chris?.email) note = "Chris Rogers has no email in Legacy ARM yet.";
      else if (!key || !from) note = "Resend isn't set up on the server.";
      else {
        const r = await fetch("https://api.resend.com/emails", {
          method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json", "Idempotency-Key": "agreement-" + id },
          body: JSON.stringify({ from, to: [chris.email], subject: "Your turn to sign: " + ascii(name) + "'s LSA agreement",
            text: name + " just signed the LSA NIL Management Agreement" + (minor ? " with a parent or guardian" : "") + ". It's your turn to countersign.\n\nOpen Legacy ARM, go to Agreements, and tap Countersign:\n" + ARM_URL }),
        });
        if (r.ok) notified = true; else note = "Resend refused the email (HTTP " + r.status + ").";
      }
      await admin.from("signed_agreements").update({ chris_notified_at: notified ? new Date().toISOString() : null, notify_error: note }).eq("id", id);
      return json({ ok: true });
    }

    const auth = req.headers.get("Authorization") || "";
    const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "Sign in to Legacy ARM." }, 401);
    const { data: me } = await admin.from("profiles").select("id,role,full_name").eq("id", user.id).maybeSingle();
    if (!me || !["admin", "agent", "intern"].includes(me.role)) return json({ error: "Team only." }, 403);

    if (action === "file") {
      const { data: row } = await admin.from("signed_agreements").select("athlete_pdf_path,final_pdf_path").eq("id", String(body.id || "")).maybeSingle();
      const path = row && (row.final_pdf_path || row.athlete_pdf_path);
      if (!path) return json({ error: "Not found." }, 404);
      const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(path, 600);
      if (error) throw error;
      return json({ url: data.signedUrl });
    }

    if (action === "countersign") {
      if (!["admin", "agent"].includes(me.role)) return json({ error: "Only an agent or admin can sign for Legacy." }, 403);
      const sig = pngFrom(body.signature);
      if (!sig) return json({ error: "Draw your signature in the box." }, 400);
      const { data: row } = await admin.from("signed_agreements").select("*").eq("id", String(body.id || "")).maybeSingle();
      if (!row) return json({ error: "Not found." }, 404);
      if (row.status !== "awaiting_company") return json({ error: "This agreement is already countersigned." }, 409);
      const { data: file, error: dlErr } = await admin.storage.from(BUCKET).download(row.athlete_pdf_path);
      if (dlErr || !file) throw dlErr || new Error("The signed PDF is missing.");
      const athleteBytes = new Uint8Array(await file.arrayBuffer());
      if ((await sha(athleteBytes)) !== row.athlete_pdf_sha256) return json({ error: "The athlete's signed copy changed since signing, so it can't be countersigned." }, 409);
      const doc = await PDFDocument.load(athleteBytes);
      await drawSig(doc, F.companySig, sig);
      await writeText(doc, F.companyDate, longDate(new Date()));
      const out = await doc.save(), hash = await sha(out), path = "agreements/" + row.id + "-final.pdf";
      const up = await admin.storage.from(BUCKET).upload(path, out, { contentType: "application/pdf", upsert: true });
      if (up.error) throw up.error;
      const { error } = await admin.from("signed_agreements").update({ status: "completed", company_signed_at: new Date().toISOString(), company_signed_by: me.id, final_pdf_path: path, final_pdf_sha256: hash }).eq("id", row.id).eq("status", "awaiting_company");
      if (error) throw error;
      return json({ ok: true });
    }

    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    console.error("agreement", String(e).slice(0, 400));
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
