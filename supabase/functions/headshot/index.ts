// Finds a player's official headshot on a public team roster page, and passes the image back
// so the browser can remove the background (roster sites don't allow cross-site image reads).
// Team members only. Public https pages only. Nothing is stored here.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Expose-Headers": "x-image-type",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const UA = "Mozilla/5.0 (compatible; LegacyARM/1.0; +https://apsframes12.github.io/legacy-crm/)";

function safeUrl(raw: string, base?: string): URL | null {
  try {
    const u = new URL(raw, base);
    if (u.protocol !== "https:") return null;
    const h = u.hostname;
    if (!h.includes(".") || /^[\d.]+$/.test(h) || h.includes(":") || /(^|\.)(localhost|internal|local)$/.test(h)) return null;
    if (/(^|\.)(instagram|facebook|twitter|x|tiktok|snapchat|threads)\.(com|net)$/.test(h)) return null; // no social media
    return u;
  } catch { return null; }
}
const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z ]/g, " ").replace(/\b(jr|sr|ii|iii|iv)\b/g, " ").replace(/\s+/g, " ").trim();
const attr = (tag: string, name: string) => { const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i")); return m ? (m[2] ?? m[3] ?? "").replace(/&amp;/g, "&") : ""; };

async function page(u: URL) {
  const r = await fetch(u, { headers: { "User-Agent": UA, "Accept": "text/html" }, redirect: "follow" });
  if (!r.ok) throw new Error("page_" + r.status);
  const t = await r.text();
  return t.slice(0, 3_000_000);
}
function imagesFor(html: string, base: string, first: string, last: string) {
  const out: { src: string; why: string }[] = [];
  const og = html.match(/<meta[^>]+property=["']og:image["'][^>]*>/i);
  for (const tag of html.match(/<img\b[^>]*>/gi) || []) {
    const alt = norm(attr(tag, "alt") + " " + attr(tag, "title"));
    const src = attr(tag, "data-src") || attr(tag, "src") || (attr(tag, "srcset").split(",").pop() || "").trim().split(" ")[0];
    const file = norm(decodeURIComponent(src || ""));
    if (!src || /logo|sponsor|icon|placeholder|default|blank/i.test(src)) continue;
    const hit = (alt.includes(last) && (alt.includes(first) || alt.includes(first.split(" ")[0]))) ? "alt" : (file.includes(last) && file.includes(first.split(" ")[0])) ? "file" : "";
    const u = hit && safeUrl(src, base);
    if (u) out.push({ src: u.href, why: hit });
  }
  if (og) { const u = safeUrl(attr(og[0], "content"), base); if (u && !/logo|default|placeholder/i.test(u.href)) out.push({ src: u.href, why: "og" }); }
  const seen = new Set<string>();
  return out.filter(x => !seen.has(x.src) && seen.add(x.src));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const auth = req.headers.get("Authorization") || "";
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: ok } = await sb.rpc("is_team_member");
    if (!ok) return json({ error: "not_team" }, 403);
    const body = await req.json().catch(() => ({}));

    if (body.action === "image") {
      const u = safeUrl(String(body.src || ""));
      if (!u) return json({ error: "bad_url" }, 400);
      const r = await fetch(u, { headers: { "User-Agent": UA, "Accept": "image/*" }, redirect: "follow" });
      const type = r.headers.get("content-type") || "";
      if (!r.ok || !type.startsWith("image/")) return json({ error: "not_image" }, 422);
      const buf = new Uint8Array(await r.arrayBuffer());
      if (buf.byteLength > 8_000_000) return json({ error: "too_big" }, 413);
      return new Response(buf, { headers: { ...CORS, "Content-Type": "application/octet-stream", "X-Image-Type": type, "Cache-Control": "no-store" } });
    }

    if (body.action === "find") {
      const start = safeUrl(String(body.url || ""));
      const name = norm(String(body.name || "")), parts = name.split(" ");
      if (!start || parts.length < 2) return json({ error: "bad_request" }, 400);
      const first = parts.slice(0, -1).join(" "), last = parts[parts.length - 1];
      let html = await page(start), where = start.href;
      let found = imagesFor(html, where, first, last);
      // A team roster page: follow the player's own roster link, then look there.
      if (!found.some(f => f.why !== "og")) {
        for (const a of html.match(/<a\b[^>]*href=["'][^"']+["'][^>]*>[\s\S]{0,400}?<\/a>/gi) || []) {
          const href = attr(a, "href"), text = norm(a.replace(/<[^>]+>/g, " ") + " " + attr(a, "aria-label") + " " + attr(a, "title"));
          if (text.includes(last) && text.includes(first.split(" ")[0]) && /roster|player|bio/i.test(href)) {
            const u = safeUrl(href, where);
            if (u && u.hostname === start.hostname) { html = await page(u); where = u.href; found = imagesFor(html, where, first, last); break; }
          }
        }
      }
      const title = (html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/\s+/g, " ").trim().slice(0, 160);
      const plain = norm(html.replace(/<[^>]+>/g, " "));
      const nameOnPage = plain.includes(name) || (plain.includes(last) && plain.includes(first.split(" ")[0]));
      return json({ source: where, title, nameOnPage, candidates: found.slice(0, 6) });
    }
    return json({ error: "bad_request" }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message || e).slice(0, 120) }, 502);
  }
});
