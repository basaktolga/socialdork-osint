// POST /api/search  { u, platforms[], excl, intext, tbs }
// Runs one Google query per platform through Serper (https://serper.dev) and
// returns normalized results. Uses SerpApi if SERPAPI_KEY is set, else Serper. The dork is built here, so the endpoint can only
// run socialdork queries, not arbitrary searches. Needs SERPER_API_KEY.
// Every valid search is logged (username, IP, approximate location) for /admin.
import { logSearch, clientInfo, readBody, sameOriginJson, checkSearchQuota } from "../lib/store.js";

const PLATFORMS = {
  instagram: ["instagram.com"],
  x: ["x.com", "twitter.com"],
  tiktok: ["tiktok.com"],
  threads: ["threads.net", "threads.com"],
  facebook: ["facebook.com"],
  youtube: ["youtube.com"],
  reddit: ["reddit.com"],
};
const TBS = new Set(["", "qdr:d", "qdr:w", "qdr:m", "qdr:y"]);
const USER_RE = /^[A-Za-z0-9._-]{1,40}$/;

// Best-effort limiter (per warm instance): 12 searches per IP per minute.
const hits = new Map();
function limited(ip) {
  const now = Date.now(), win = 60_000;
  const arr = (hits.get(ip) || []).filter((t) => now - t < win);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 12;
}

// Server-side variants, tried in order until one returns on-platform results.
// -inurl: is left out on purpose: combined with site: it can make Google drop
// the site restriction. The account's own pages are filtered in code instead.
function variants(key, u, intext) {
  const sites = PLATFORMS[key];
  const S = sites.length === 1 ? `site:${sites[0]}` : "(" + sites.map((s) => `site:${s}`).join(" OR ") + ")";
  const term = intext ? `intext:"${u}"` : `"${u}"`;
  const name = { instagram: "instagram", x: "twitter", tiktok: "tiktok", threads: "threads", facebook: "facebook", youtube: "youtube", reddit: "reddit" }[key];
  return [`${S} ${term}`, `"${u}" ${name}`];
}

function dork(key, u, excl, intext) {
  const sites = PLATFORMS[key];
  const S = sites.length === 1 ? `site:${sites[0]}` : "(" + sites.map((s) => `site:${s}`).join(" OR ") + ")";
  const term = intext ? `intext:"${u}"` : `"${u}"`;
  const ex = excl ? " " + sites.map((s) => `-inurl:${s}/${u}`).join(" ") : "";
  return `${S} ${term}${ex}`;
}

async function upstreamError(r, who) {
  const text = await r.text().catch(() => "");
  console.error(who + " error", r.status, text.slice(0, 300));
  const err = new Error("upstream " + r.status);
  err.status = r.status;
  return err;
}

// Serper (serper.dev). Note: free Serper accounts reject operators like site:.
async function serper(q, tbs, key) {
  const body = { q, num: 20 };
  if (tbs) body.tbs = tbs;
  const r = await fetch("https://google.serper.dev/search", {
    method: "POST",
    headers: { "X-API-KEY": key, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw await upstreamError(r, "serper");
  const j = await r.json();
  return Array.isArray(j.organic) ? j.organic : [];
}

// SerpApi (serpapi.com), Google engine.
async function serpapi(q, tbs, key) {
  const qs = new URLSearchParams({ engine: "google", q, api_key: key, hl: "tr" });
  if (tbs) qs.set("tbs", tbs);
  const r = await fetch("https://serpapi.com/search.json?" + qs);
  if (!r.ok) throw await upstreamError(r, "serpapi");
  const j = await r.json();
  if (j.error && !/hasn't returned any results/i.test(j.error)) {
    console.error("serpapi error", j.error);
    const err = new Error(j.error); err.status = /invalid api key|run out/i.test(j.error) ? 401 : 502; throw err;
  }
  const st = j.search_information?.organic_results_state;
  if (st && st !== "Results for exact spelling") console.log("serpapi state", st, "|", q);
  return (Array.isArray(j.organic_results) ? j.organic_results : []).map((o) => ({
    title: o.title, link: o.link, snippet: o.snippet, date: o.date,
  }));
}

// Google sometimes ignores site: and falls back to unrelated results; keep only
// links that really belong to the platform that was searched.
function hostOk(link, sites) {
  try {
    const h = new URL(link).hostname.toLowerCase().replace(/^(www|m|mobile|vm|vt)\./, "");
    return sites.some((s) => h === s || h.endsWith("." + s));
  } catch { return false; }
}
// The searched account's own profile or posts (x.com/<u>, instagram.com/<u>/..., tiktok.com/@<u>/...).
function isOwn(link, u) {
  try {
    const seg = new URL(link).pathname.split("/").filter(Boolean)[0] || "";
    return seg.replace(/^@/, "").toLowerCase() === u.toLowerCase();
  } catch { return false; }
}
// Undo the common UTF-8-read-as-Latin-1 garbling (e.g. "agencyâ€™s").
function fixText(t) {
  return String(t || "")
    .replace(/â€™/g, "’").replace(/â€˜/g, "‘").replace(/â€œ/g, "“").replace(/â€\u009d|â€\x9d/g, "”")
    .replace(/â€“/g, "–").replace(/â€”/g, "—").replace(/â€¦/g, "…").replace(/Â /g, " ");
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "method" });
  if (!sameOriginJson(req)) return res.status(403).json({ error: "forbidden" });

  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "anon";
  if (limited(ip)) return res.status(429).json({ error: "rate_limited" });

  const b = readBody(req);
  const u = String(b.u || "").trim().replace(/^@+/, "");
  if (!USER_RE.test(u)) return res.status(400).json({ error: "bad_username" });
  const platforms = [...new Set((Array.isArray(b.platforms) ? b.platforms : []).filter((p) => PLATFORMS[p]))];
  if (!platforms.length) return res.status(400).json({ error: "no_platforms" });
  const tbs = TBS.has(b.tbs) ? b.tbs : "";
  const excl = b.excl !== false, intext = b.intext === true;
  const who = clientInfo(req);

  const serpapiKey = (process.env.SERPAPI_KEY || "").trim();
  const serperKey = (process.env.SERPER_API_KEY || "").trim();
  const key = serpapiKey || serperKey;
  if (key) {
    const over = await checkSearchQuota(who.ip);
    if (over) return res.status(429).json({ error: over === "ip" ? "ip_daily_limit" : "global_daily_limit" });
  }
  const run = serpapiKey ? serpapi : serper;
  if (!key) {
    await logSearch({ u, platforms, tbs, excl, intext, ...who, results: null, note: "api_key_missing" });
    return res.status(503).json({ error: "not_configured" });
  }

  const settled = await Promise.allSettled(
    platforms.map(async (p) => {
      let last = { platform: p, query: "", items: [] };
      for (const q of variants(p, u, intext)) {
        const items = await run(q, tbs, key);
        const usable = items.filter((it) => it?.link && hostOk(it.link, PLATFORMS[p]) && !(excl && isOwn(it.link, u)));
        console.log("variant", p, JSON.stringify(q), "raw", items.length, "usable", usable.length);
        last = { platform: p, query: q, items };
        if (usable.length) break;
      }
      return last;
    })
  );

  const seen = new Set(), results = [], errors = [];
  let dropped = 0;
  settled.forEach((s, i) => {
    if (s.status !== "fulfilled") { if (!s.reason?.status) console.error("serper fetch failed", s.reason?.message); errors.push({ platform: platforms[i], status: s.reason?.status || 500 }); return; }
    for (const it of s.value.items) {
      if (!it || !it.link || seen.has(it.link)) continue;
      if (!hostOk(it.link, PLATFORMS[s.value.platform])) { dropped++; continue; }
      if (excl && isOwn(it.link, u)) { dropped++; continue; }
      seen.add(it.link);
      results.push({
        platform: s.value.platform,
        title: fixText(it.title).slice(0, 300),
        link: String(it.link),
        snippet: fixText(it.snippet).slice(0, 600),
        date: it.date ? String(it.date).slice(0, 40) : null,
      });
    }
  });

  await logSearch({ u, platforms, tbs, excl, intext, ...who, results: results.length });

  if (!results.length && errors.length === platforms.length) {
    const st = errors[0].status;
    return res.status(502).json({ error: st === 401 || st === 403 ? "bad_key" : "upstream", errors });
  }
  if (dropped) console.log("filtered out", dropped, "off-platform/own results for", platforms.join(","));
  return res.status(200).json({ u, count: results.length, results, errors });
}
