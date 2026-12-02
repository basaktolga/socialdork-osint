import { isAdmin, readLogs } from "../../lib/store.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).json({ error: "method" });
  if (!isAdmin(req)) return res.status(401).json({ error: "unauthorized" });
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) return res.status(503).json({ error: "no_storage" });
  try {
    const limit = Math.min(500, Math.max(1, Number(req.query?.limit) || 200));
    const data = await readLogs(limit);
    return res.status(200).json(data);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "read_failed" });
  }
}
