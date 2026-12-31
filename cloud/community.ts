// Chemboard-Community als Supabase Edge Function. Spricht dieselbe Sprache wie server/server.js.
const BASE = Deno.env.get("SUPABASE_URL")!;
const secret = (() => { try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default as string; } catch { return ""; } })();
const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const AUTH: Record<string, string> = secret ? { apikey: secret } : { apikey: legacy, authorization: `Bearer ${legacy}` };
const MAX = 4 * 1024 * 1024;
const CATS = ["Reaktion", "Comedy", "Alarm", "Game", "Sci-Fi", "Labor", "Natur", "Horror", "Musik", "Alltag", "Eigene"];
const TYPES: Record<string, string> = { mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", flac: "audio/flac", m4a: "audio/mp4", webm: "audio/webm" };

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b as ArrayBuffer)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (x: string | Uint8Array) => hex(await crypto.subtle.digest("SHA-256", (typeof x === "string" ? new TextEncoder().encode(x) : x) as BufferSource));
const random = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));
const clean = (s: string | null, n: number) => [...String(s || "").replace(/[\u0000-\u001f\u007f<>\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim()].slice(0, n).join("");
const send = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff", "cache-control": "no-store" } });
const fail = (status: number, error: string) => send({ error }, status);

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const r = await fetch(`${BASE}/rest/v1/rpc/${fn}`, { method: "POST", headers: { ...AUTH, "content-type": "application/json" }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`${fn}: ${r.status} ${await r.text()}`);
  const t = await r.text(); return (t ? JSON.parse(t) : null) as T;
}
const store = (method: string, path: string, body?: Uint8Array, type?: string) =>
  fetch(`${BASE}/storage/v1/object/sounds/${path}`, { method, headers: { ...AUTH, ...(type ? { "content-type": type } : {}) }, body: body as BodyInit | undefined });

function sniff(b: Uint8Array): string | null {
  const s = (a: number, e: number) => String.fromCharCode(...b.subarray(a, e));
  if (b.length < 16) return null;
  if (s(0, 4) === "RIFF" && s(8, 12) === "WAVE") return "wav";
  if (s(0, 4) === "OggS") return "ogg";
  if (s(0, 4) === "fLaC") return "flac";
  if (s(4, 8) === "ftyp") return "m4a";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "webm";
  if (s(0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "mp3";
  return null;
}
async function readBody(req: Request, max: number): Promise<Uint8Array | null> {
  if (Number(req.headers.get("content-length")) > max) return null;
  const parts: Uint8Array[] = []; let n = 0;
  if (req.body) for await (const c of req.body) { n += c.length; if (n > max) return null; parts.push(c); }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}

async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url), path = url.pathname.replace(/^\/community/, "") || "/", q = url.searchParams;
  const me = clean(req.headers.get("x-client"), 64), token = req.headers.get("x-admin");
  const admin = token && token.length >= 32 ? await rpc<boolean>("cb_admin", { p_hash: await sha(token) }) : false;
  // Der Anschluss wird nur als Hash mit geheimem Zusatz benutzt, nie im Klartext gespeichert.
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "?";
  const who = (await sha(ip + (secret || legacy))).slice(0, 24);
  const slow = async (kind: string, max: number) => !(await rpc<boolean>("cb_hit", { p_who: who, p_kind: kind, p_max: max }));

  if (path === "/" || path === "/api") return send({ app: "chemboard", sounds: await rpc<number>("cb_count"), moderation: true, admin });
  if (path === "/api/claim" && req.method === "POST") {
    if (await slow("claim", 10)) return fail(429, "Zu viele Versuche. Warte eine Stunde.");
    const body = await readBody(req, 200), code = body ? new TextDecoder().decode(body).trim().toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
    if (!token || token.length < 32) return fail(400, "Kennung fehlt");
    return (await rpc<boolean>("cb_claim", { p_code: await sha(code), p_admin: await sha(token) })) ? send({ ok: true }) : fail(403, "Dieser Code ist falsch, abgelaufen oder schon benutzt.");
  }
  const m = path.match(/^\/api\/sounds(?:\/([a-f0-9]{16})(?:\/(audio|like|report|approve))?)?$/);
  if (!m) return fail(404, "Nicht gefunden");
  const [, id, act] = m;

  if (!id && req.method === "GET") {
    const pending = q.get("pending") === "1"; if (pending && !admin) return fail(403, "Nur für Moderatoren");
    return send(await rpc("cb_list", { p_q: clean(q.get("q"), 60), p_cat: q.get("cat") || "", p_sort: q.get("sort") || "neu", p_page: Math.min(1000, Math.max(0, parseInt(q.get("page") || "0") || 0)), p_pending: pending, p_client: me, p_admin: admin }));
  }
  if (!id && req.method === "POST") {
    if (!admin && await slow("upload", 20)) return fail(429, "Zu viele Uploads. Versuch es in einer Stunde wieder.");
    const name = clean(q.get("name"), 40); if (!name) return fail(400, "Der Sound braucht einen Namen.");
    const buf = await readBody(req, MAX); if (!buf) return fail(413, "Die Datei ist größer als 4 MB.");
    const ext = sniff(buf); if (!ext) return fail(415, "Das ist keine unterstützte Audiodatei (MP3, WAV, OGG, FLAC, M4A, WebM).");
    const key = random(18), sid = random(8), cat = q.get("cat") || "", file = `${sid}.${ext}`;
    const up = await store("POST", file, buf, TYPES[ext]); if (!up.ok) { console.error("storage", up.status, await up.text()); return fail(502, "Der Speicher antwortet nicht. Versuch es gleich nochmal."); }
    const r = await rpc<Record<string, unknown>>("cb_add", { p: { id: sid, name, cat: CATS.includes(cat) ? cat : "Eigene", by: clean(q.get("by"), 24) || "Anonym", dur: Math.min(600, Math.max(0, Number(q.get("dur")) || 0)), ext, size: buf.length, hash: await sha(buf), key_hash: await sha(key), status: admin ? "ok" : "wartet" }, p_client: me }).catch(async (e) => { await store("DELETE", file); throw e; });
    if (r.error) { await store("DELETE", file); return fail(Number(r.code) || 400, String(r.error)); }
    return send({ ...r, key }, 201);
  }
  if (!id) return fail(405, "Nicht erlaubt");

  const s = await rpc<{ id: string; ext: string; size: number; status: string; key_hash: string } | null>("cb_get", { p_id: id });
  const own = !!s && !!req.headers.get("x-key") && (await sha(req.headers.get("x-key")!)) === s.key_hash;
  if (!s || (s.status !== "ok" && !admin && !own)) return fail(404, "Diesen Sound gibt es nicht mehr.");
  if (!act && req.method === "GET") return send(await rpc("cb_view", { p_id: id, p_client: me, p_admin: admin }));
  if (act === "audio" && req.method === "GET") {
    const f = await store("GET", `${s.id}.${s.ext}`); if (!f.ok) return fail(404, "Die Datei fehlt auf dem Server.");
    if (q.get("get") === "1" && !(await slow("get", 200))) await rpc("cb_got", { p_id: id });
    return new Response(f.body, { headers: { "content-type": TYPES[s.ext], "x-content-type-options": "nosniff", "content-disposition": "attachment", "cache-control": "private, max-age=86400" } });
  }
  if (act === "like" && req.method === "POST") { if (!me) return fail(400, "Kennung fehlt"); if (await slow("like", 120)) return fail(429, "Etwas langsamer bitte."); return send(await rpc("cb_like", { p_id: id, p_client: me })); }
  if (act === "report" && req.method === "POST") { if (await slow("report", 30)) return fail(429, "Zu viele Meldungen. Versuch es später wieder."); await rpc("cb_report", { p_id: id, p_who: who }); return send({ ok: true }); }
  if (act === "approve" && req.method === "POST") { if (!admin) return fail(403, "Nur für Moderatoren"); await rpc("cb_approve", { p_id: id }); return send({ ok: true }); }
  if (!act && req.method === "DELETE") {
    if (!admin && !own) return fail(403, "Nur wer den Sound hochgeladen hat, kann ihn löschen.");
    await store("DELETE", `${s.id}.${s.ext}`); await rpc("cb_delete", { p_id: id }); return send({ ok: true });
  }
  return fail(405, "Nicht erlaubt");
}
Deno.serve(async (req: Request) => { try { return await handle(req); } catch (e) { console.error(e); return fail(500, "Der Community-Server hat gerade ein Problem. Versuch es gleich nochmal."); } });
