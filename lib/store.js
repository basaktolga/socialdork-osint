// Shared helpers: search logging (private Vercel Blob) and admin session cookies.
import { put, list, get } from "@vercel/blob";
import crypto from "node:crypto";

export const LOG_PREFIX = "logs/";
const LOG_TTL_DAYS = 180;

export function clientInfo(req) {
  const h = req.headers;
  const dec = (v) => { try { return v ? decodeURIComponent(String(v)) : null; } catch { return String(v); } };
  const ip = String(h["x-real-ip"] || String(h["x-forwarded-for"] || "").split(",")[0] || "").trim() || null;
  return {
    ip,
    city: dec(h["x-vercel-ip-city"]),
    region: dec(h["x-vercel-ip-country-region"]),
    country: dec(h["x-vercel-ip-country"]),
    lat: h["x-vercel-ip-latitude"] ? Number(h["x-vercel-ip-latitude"]) : null,
    lon: h["x-vercel-ip-longitude"] ? Number(h["x-vercel-ip-longitude"]) : null,
    ua: String(h["user-agent"] || "").slice(0, 200),
  };
}

// Never throws: a failed log must not break the search.
export async function logSearch(entry) {
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) return false;
  try {
    const ts = new Date().toISOString();
    await put(`${LOG_PREFIX}${ts.replace(/[:.]/g, "-")}.json`, JSON.stringify({ ts, ...entry }), {
      access: "private",
      addRandomSuffix: true,
      contentType: "application/json",
      ttlDays: LOG_TTL_DAYS,
    });
    return true;
  } catch (e) {
    console.error("log failed", e?.message);
    return false;
  }
}

export async function readLogs(limit = 150) {
  const out = [];
  let cursor;
  do {
    const page = await list({ prefix: LOG_PREFIX, limit: 1000, cursor });
    out.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor && out.length < 5000);
  out.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
  const total = out.length;
  const rows = await Promise.all(
    out.slice(0, limit).map(async (b) => {
      try {
        const r = await get(b.pathname, { access: "private" });
        if (!r || r.statusCode !== 200) return null;
        return JSON.parse(await new Response(r.stream).text());
      } catch { return null; }
    })
  );
  return { total, rows: rows.filter(Boolean) };
}

// ---- admin session ----
const COOKIE = "sd_admin";
const TTL = 12 * 3600 * 1000;
const sign = (v) => crypto.createHmac("sha256", "socialdork:" + (process.env.ADMIN_PASSWORD || "")).update(v).digest("base64url");

export function checkPassword(given) {
  const real = process.env.ADMIN_PASSWORD || "";
  if (!real) return false;
  const a = crypto.createHash("sha256").update(String(given || "")).digest();
  const b = crypto.createHash("sha256").update(real).digest();
  return crypto.timingSafeEqual(a, b);
}
export function sessionCookie() {
  const exp = String(Date.now() + TTL);
  return `${COOKIE}=${exp}.${sign(exp)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${TTL / 1000}`;
}
export const clearCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
export function isAdmin(req) {
  if (!process.env.ADMIN_PASSWORD) return false;
  const m = String(req.headers.cookie || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!m) return false;
  const [exp, sig] = m[1].split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const want = sign(exp);
  return sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
}

export function readBody(req) {
  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = {}; } }
  return b || {};
}
