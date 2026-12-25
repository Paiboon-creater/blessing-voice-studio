// Lightweight server-side anti-spam guardrails (rate limit + input validation + quota helper)
const buckets = new Map();

function getClientIp(req) {
  const fwd = req.headers["x-forwarded-for"] || req.headers["x-real-ip"] || "";
  return String(fwd).split(",")[0].trim() || "unknown";
}

function checkRateLimit(req, scope, maxRequests, windowMs = 60_000) {
  const now = Date.now();
  const key = `${scope}:${getClientIp(req)}`;
  let list = buckets.get(key) || [];
  list = list.filter((ts) => now - ts < windowMs);
  if (list.length >= maxRequests) {
    buckets.set(key, list);
    return false;
  }
  list.push(now);
  buckets.set(key, list);

  // Prevent unbounded memory growth
  if (buckets.size > 1000) {
    for (const [k, v] of buckets.entries()) {
      if (v.length === 0 || now - v[v.length - 1] > windowMs) buckets.delete(k);
    }
  }
  return true;
}

function isSafeId(val) {
  return /^[a-zA-Z0-9_-]{1,64}$/.test(String(val || ""));
}

async function getTableCount(url, headers, queryPath) {
  try {
    const r = await fetch(`${url}/rest/v1/${queryPath}`, {
      method: "HEAD",
      headers: { ...headers, Prefer: "count=exact" },
    });
    const range = r.headers.get("content-range") || "";
    const m = range.match(/\/(\d+)$/);
    return m ? Number(m[1]) : 0;
  } catch {
    return 0;
  }
}

module.exports = { checkRateLimit, isSafeId, getTableCount };
