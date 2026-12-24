// Local Server for instant testing on http://localhost:3005
// Supports /api/tts, /api/recordings, /api/cards (either Supabase via .env or local-data.json)
const http = require("http");
const fs = require("fs");
const path = require("path");
const url = require("url");

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3005);
const DATA_FILE = path.join(ROOT, "local-data.json");

// Load .env if present
const envFile = path.join(ROOT, ".env.local");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
  }
}

const ttsHandler = require("./api/tts.js");
const recordingsHandler = require("./api/recordings.js");
const cardsHandler = require("./api/cards.js");

function readLocalStore() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch {
    return { recordings: {}, cards: [] };
  }
}
function writeLocalStore(obj) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(obj, null, 2), "utf8");
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
};

function wrapRes(res) {
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (obj) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(obj));
  };
  res.send = (buf) => res.end(buf);
  return res;
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => { data += c; });
    req.on("end", () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch { resolve({}); }
    });
  });
}

const server = http.createServer(async (req, res) => {
  wrapRes(res);
  const parsed = url.parse(req.url, true);
  req.query = parsed.query || {};

  if (parsed.pathname === "/api/tts") {
    return ttsHandler(req, res);
  }

  if (parsed.pathname === "/api/recordings") {
    req.body = req.method === "POST" ? await readBody(req) : {};
    if (process.env.SUPABASE_URL && (process.env.SUPABASE_KEY || process.env.SUPABASE_ANON_KEY)) {
      return recordingsHandler(req, res);
    }
    // Local file-backed cloud emulator when running locally without Supabase env
    const store = readLocalStore();
    if (req.method === "GET") {
      return res.json({ mode: "cloud", rows: Object.values(store.recordings) });
    }
    if (req.method === "POST") {
      const b = req.body;
      const key = `${b.card_id}__${b.lang}`;
      const prev = store.recordings[key];
      const row = {
        card_id: b.card_id,
        lang: b.lang,
        speaker_name: b.speaker_name || "ผู้บันทึก",
        mime_type: b.mime_type || "audio/webm",
        audio_data: b.audio_data,
        duration_sec: b.duration_sec || 0,
        take_count: (prev ? Number(prev.take_count) || 1 : 0) + 1,
        updated_at: new Date().toISOString(),
      };
      store.recordings[key] = row;
      writeLocalStore(store);
      return res.json({ ok: true, mode: "cloud", row });
    }
    if (req.method === "DELETE") {
      delete store.recordings[`${req.query.card_id}__${req.query.lang}`];
      writeLocalStore(store);
      return res.json({ ok: true, mode: "cloud" });
    }
  }

  if (parsed.pathname === "/api/cards") {
    req.body = req.method === "POST" ? await readBody(req) : {};
    if (process.env.SUPABASE_URL && (process.env.SUPABASE_KEY || process.env.SUPABASE_ANON_KEY)) {
      return cardsHandler(req, res);
    }
    const store = readLocalStore();
    if (req.method === "GET") return res.json({ mode: "cloud", rows: store.cards || [] });
    if (req.method === "POST") {
      const row = { ...req.body, id: req.body.id || `custom-${Date.now()}`, created_at: new Date().toISOString() };
      store.cards.push(row);
      writeLocalStore(store);
      return res.json({ ok: true, mode: "cloud", row });
    }
  }

  let filePath = path.join(ROOT, parsed.pathname === "/" ? "index.html" : parsed.pathname);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(ROOT, "index.html");
  }
  const ext = path.extname(filePath).toLowerCase();
  res.setHeader("Content-Type", MIME[ext] || "application/octet-stream");
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`🎙️ Blessing Voice Studio running at http://localhost:${PORT}`);
});
