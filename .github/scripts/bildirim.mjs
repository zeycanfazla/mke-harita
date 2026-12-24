// O gün planlanmış ziyaretleri, firmanın sahibine telefon bildirimi olarak gönderir. Günde bir kez, 08.50'de.
import { readFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";

const read = f => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null);
const fbKey = s => String(s).replace(/[.$#\[\]\/]/g, "_");
const pad = n => String(n).padStart(2, "0");
export const trNow = (t = Date.now()) => new Date(t + 3 * 3600e3);   // Türkiye UTC+3; UTC alanlarından okunur
const day = d => `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;
const num = s => { const m = /^(\d\d)\.(\d\d)\.(\d{4})$/.exec(s || ""); return m ? Number(m[3] + m[2] + m[1]) : 0; };

// Kayıtlı dosya + Firebase'de bekleyen değişiklikler (anahtarsız telefondan girilenler)
export function merge(a = {}, b = {}) {
  const r = { ...(a || {}) };
  for (const [k, v] of Object.entries(b || {})) if (v && (!r[k] || String(v.at || "") > String(r[k].at || ""))) r[k] = v;
  return r;
}
export function message(doc, pend, today) {
  const plan = merge(doc.plan, pend.plan), added = merge(doc.added, pend.added), firms = new Map((doc.firms || []).map(f => [f.code, f]));
  for (const x of Object.values(added)) { if (x.del) firms.delete(x.code); else if (!firms.has(x.code)) firms.set(x.code, x); }
  // Anahtarsız telefondan silinmiş, dosyaya henüz geçmemiş firmalar
  for (const [code, x] of Object.entries(pend.del || {})) if (x && x.op !== "geri" && String(x.at || "") > String(doc.uploadedAt || "") && String(x.at || "") > String(((doc.del || {})[code] || {}).at || "")) firms.delete(code);
  const banned = new Set((doc.bans || []).map(b => b.code)), t = num(today), due = [];
  let late = 0;
  for (const [code, p] of Object.entries(plan)) {
    const f = firms.get(code), d = num(p.d);
    if (!f || !d || banned.has(code)) continue;
    if (d === t) due.push({ at: p.t || "", s: (p.t ? p.t + " " : "") + f.name + (p.n ? ` (${p.n})` : "") }); else if (d < t) late++;
  }
  if (!due.length) return null;
  const list = due.sort((a, b) => (a.at || "99").localeCompare(b.at || "99")).slice(0, 5).map(x => x.s).map(x => "• " + (x.length > 90 ? x.slice(0, 89) + "…" : x)).join("\n");
  return { title: due.length === 1 ? "Bugün 1 planlı ziyaretiniz var" : `Bugün ${due.length} planlı ziyaretiniz var`, body: list + (due.length > 5 ? `\n+${due.length - 5} firma daha` : "") + (late ? `\nAyrıca günü geçmiş ${late} plan var.` : "") };
}

async function main() {
  const cfg = read("data/config.json") || {}, test = process.env.DENEME === "true", priv = process.env.VAPID_PRIVATE_KEY;
  if (!cfg.dbUrl || !cfg.vapid || !priv) { console.log("Kurulum tamamlanmamış, bildirim gönderilmedi.", { firebase: !!cfg.dbUrl, acikAnahtar: !!cfg.vapid, gizliAnahtar: !!priv }); if (test) process.exitCode = 1; return; }
  if (!/^https:\/\/[a-z0-9.-]+\.(firebaseio\.com|firebasedatabase\.app)$/.test(cfg.dbUrl)) throw new Error("Firebase adresi geçersiz");
  const db = async (path, method = "GET", body) => { const r = await fetch(`${cfg.dbUrl}/${path}.json`, { method, body: body === undefined ? undefined : JSON.stringify(body) }); if (!r.ok) throw new Error(`Firebase ${r.status}`); return r.json(); };
  const now = trNow(), min = now.getUTCHours() * 60 + now.getUTCMinutes(), target = 8 * 60 + 50;
  if (!test) {
    if (min > 12 * 60) { console.log("Saat çok geç, bugün gönderilmeyecek."); return; }
    const wait = target * 60 - (min * 60 + now.getUTCSeconds());
    if (wait > 0) { console.log(`08.50 bekleniyor: ${Math.round(wait / 60)} dk`); await new Promise(r => setTimeout(r, wait * 1000)); }
  }
  if (!test) try { execSync("git fetch -q --depth 1 origin main && git checkout -q FETCH_HEAD -- data"); } catch { console.log("Güncel veri alınamadı, başlangıçtaki kopya kullanılacak."); }   // beklerken yapılan değişiklikler
  const today = day(trNow()), mark = "pushlog/" + today.split(".").reverse().join("-");
  if (!test) { if (await db(mark)) { console.log("Bugün zaten gönderilmiş."); return; } await db(mark, "PUT", new Date().toISOString()); }
  const { default: webpush } = await import("web-push");
  webpush.setVapidDetails("https://zeycanfazla.github.io/mke-harita/", cfg.vapid, priv);
  const all = (await db("push")) || {};
  for (const user of ["zeycan.fazla1", "ilayda.mazi1"]) {
    const k = fbKey(user), subs = Object.entries(all[k] || {}), doc = read(`data/${user}.json`) || {};
    const pend = { plan: await db(`plan/${k}`), added: await db(`added/${k}`), del: await db(`del/${k}`) };
    const msg = message(doc, pend, today) || (test ? { title: "MKE deneme bildirimi", body: "Bildirimler çalışıyor. Bugün için planlı ziyaret yok." } : null);
    console.log(user, "cihaz:", subs.length, "mesaj:", msg ? "var" : "yok");
    if (!msg) continue;
    for (const [id, s] of subs) {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(msg), { TTL: 6 * 3600, urgency: "high" }); console.log("  gönderildi"); }
      catch (e) { console.log("  gönderilemedi:", e.statusCode || e.message); if (e.statusCode === 404 || e.statusCode === 410) await db(`push/${k}/${id}`, "DELETE").catch(() => {}); else process.exitCode = 1; }
    }
  }
}
if (process.argv[1] && import.meta.url === new URL("file://" + process.argv[1]).href) main().catch(e => { console.error(e.message); process.exit(1); });
