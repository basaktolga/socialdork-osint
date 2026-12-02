import { checkPassword, sessionCookie, clearCookie, readBody, sameOriginJson, loginLocked, recordLoginFail } from "../../lib/store.js";

// Slow down guessing: 8 failed attempts per IP per 15 minutes (per warm instance).
const fails = new Map();

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "DELETE") { res.setHeader("Set-Cookie", clearCookie); return res.status(204).end(); }
  if (req.method !== "POST") return res.status(405).json({ error: "method" });
  if (!sameOriginJson(req)) return res.status(403).json({ error: "forbidden" });
  if (!process.env.ADMIN_PASSWORD) return res.status(503).json({ error: "not_configured" });

  const ip = String(req.headers["x-real-ip"] || req.headers["x-forwarded-for"] || "anon").split(",")[0].trim();
  const now = Date.now(), recent = (fails.get(ip) || []).filter((t) => now - t < 15 * 60_000);
  if (recent.length >= 8 || await loginLocked(ip)) return res.status(429).json({ error: "too_many_attempts" });

  const { password } = readBody(req);
  if (!checkPassword(password)) {
    recent.push(now); fails.set(ip, recent); await recordLoginFail(ip);
    await new Promise((r) => setTimeout(r, 400));
    return res.status(401).json({ error: "wrong_password" });
  }
  fails.delete(ip);
  res.setHeader("Set-Cookie", sessionCookie());
  return res.status(200).json({ ok: true });
}
