import { getStore } from "@netlify/blobs";
import { USERS } from "../lib/users.mjs";

export const config = { path: "/api/pricetags" };

const H = { "content-type": "application/json", "cache-control": "no-store" };
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: H });
const DRE = /^\d{4}-\d{2}-\d{2}$/;
const STAFF = Object.keys(USERS).filter((u) => USERS[u][1] === "staff");
const cl = (s, n) => String(s ?? "").slice(0, n);

export default async (req) => {
  const u = String(req.headers.get("x-cp-user") || "").trim().toLowerCase();
  const e = USERS[u];
  if (!e || e[0] !== (req.headers.get("x-cp-hash") || ""))
    return J({ error: "Login tidak valid. Silakan login ulang." }, 401);
  const A = e[1] === "admin";

  const store = getStore({ name: "price-tags", consistency: "strong" });
  const url = new URL(req.url);
  const get = async (k, d) => (await store.get(k, { type: "json" })) ?? d;

  if (req.method === "GET") {
    if (url.searchParams.get("list")) return J({ list: await get("idx", []) });
    const date = url.searchParams.get("date");
    if (!DRE.test(date || "")) return J({ error: "Tanggal tidak valid" }, 400);
    const meta = (await get("idx", [])).find((x) => x.date === date) || null;
    return J({
      meta,
      rows: await get("r/" + date, []),
      prog: await get("p/" + date, {}),
      assign: await get("a/" + date, {}),
    });
  }
  if (req.method !== "POST") return J({ error: "method not allowed" }, 405);

  let b;
  try { b = await req.json(); } catch { return J({ error: "bad json" }, 400); }
  if (!DRE.test(b.date || "")) return J({ error: "Tanggal tidak valid" }, 400);
  const date = b.date, now = new Date().toISOString();
  const deny = () => J({ error: "Khusus admin" }, 403);

  if (b.op === "import") {
    if (!A) return deny();
    const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 20000).map((r) => [
      cl(r[0], 20), cl(r[1], 20), cl(r[2], 200), cl(r[3], 60), cl(r[4], 60), cl(r[5], 60), cl(r[6], 60), cl(r[7], 12), +r[8] || 0, +r[9] || 0,
    ]).filter((r) => r[0]);
    if (!rows.length) return J({ error: "Tidak ada baris yang valid" }, 400);
    await store.setJSON("r/" + date, rows);
    const keep = new Set(rows.map((r) => r[0]));
    const prog = await get("p/" + date, {});
    for (const k of Object.keys(prog)) if (!keep.has(k)) delete prog[k];
    await store.setJSON("p/" + date, prog);
    let idx = (await get("idx", [])).filter((x) => x.date !== date);
    idx.unshift({ date, n: rows.length, at: now, by: u, store: cl(b.store, 20) });
    idx.sort((a, c) => (a.date < c.date ? 1 : -1));
    for (const old of idx.slice(60)) {
      await store.delete("r/" + old.date); await store.delete("p/" + old.date); await store.delete("a/" + old.date);
    }
    idx = idx.slice(0, 60);
    await store.setJSON("idx", idx);
    return J({ ok: true, n: rows.length });
  }
  if (b.op === "assignCat") {
    if (!A) return deny();
    const a = await get("a/" + date, {});
    const to = STAFF.includes(b.to) ? b.to : "";
    if (to) a[cl(b.cat, 60)] = to; else delete a[cl(b.cat, 60)];
    await store.setJSON("a/" + date, a);
    return J({ assign: a });
  }
  if (b.op === "delDay") {
    if (!A) return deny();
    await store.delete("r/" + date); await store.delete("p/" + date); await store.delete("a/" + date);
    const idx = (await get("idx", [])).filter((x) => x.date !== date);
    await store.setJSON("idx", idx);
    return J({ ok: true });
  }
  if (b.op === "mark") {
    if (!["B", "P", "S", "K"].includes(b.status)) return J({ error: "Status tidak valid" }, 400);
    const keys = (Array.isArray(b.keys) ? b.keys : []).slice(0, 6000).map((k) => cl(k, 20));
    if (!keys.length) return J({ error: "Tidak ada barang dipilih" }, 400);
    if (!A) {
      const rows = await get("r/" + date, []);
      const a = await get("a/" + date, {});
      const cat = new Map(rows.map((r) => [r[0], r[3]]));
      const bad = keys.filter((k) => a[cat.get(k)] && a[cat.get(k)] !== u);
      if (bad.length) return J({ error: "Ada barang yang ditugaskan ke petugas lain." }, 403);
    }
    const p = await get("p/" + date, {});
    for (const k of keys) { if (b.status === "B") delete p[k]; else p[k] = [b.status, u, now]; }
    await store.setJSON("p/" + date, p);
    return J({ ok: true, at: now });
  }
  return J({ error: "unknown op" }, 400);
};
