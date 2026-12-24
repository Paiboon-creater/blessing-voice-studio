// Dual-Mode Storage: Cloud (Vercel /api/recordings & /api/cards -> Supabase) + IndexedDB Local Cache/Fallback
(function () {
  const DB_NAME = "blessing_voice_studio_db_v1";
  const STORE_REC = "recordings";
  const STORE_CARDS = "custom_cards";

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_REC)) {
          db.createObjectStore(STORE_REC, { keyPath: "key" }); // `${card_id}__${lang}`
        }
        if (!db.objectStoreNames.contains(STORE_CARDS)) {
          db.createObjectStore(STORE_CARDS, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGetAll(storeName) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbPut(storeName, obj) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(obj);
      tx.oncomplete = () => resolve(obj);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbDelete(storeName, key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  let syncMode = "local"; // "cloud" | "local"

  async function loadAll() {
    let recordingsMap = {};
    let customCards = [];

    // 1. Try Cloud API first
    try {
      const [recRes, cardRes] = await Promise.all([
        fetch("/api/recordings", { cache: "no-store" }),
        fetch("/api/cards", { cache: "no-store" }),
      ]);
      if (recRes.ok) {
        const recJson = await recRes.json();
        if (recJson.mode === "cloud") {
          syncMode = "cloud";
          for (const row of recJson.rows || []) {
            const key = `${row.card_id}__${row.lang}`;
            recordingsMap[key] = row;
            // Cache locally for instant playback/backup
            await idbPut(STORE_REC, { ...row, key }).catch(() => {});
          }
          if (cardRes.ok) {
            const cardJson = await cardRes.json();
            customCards = Array.isArray(cardJson.rows) ? cardJson.rows : [];
          }
          return { mode: "cloud", recordingsMap, customCards };
        }
      }
    } catch {
      // Fallback to IndexedDB
    }

    // 2. Fallback: IndexedDB local storage
    syncMode = "local";
    const localRecs = await idbGetAll(STORE_REC).catch(() => []);
    for (const row of localRecs) {
      const key = `${row.card_id}__${row.lang}`;
      recordingsMap[key] = row;
    }
    customCards = await idbGetAll(STORE_CARDS).catch(() => []);
    return { mode: "local", recordingsMap, customCards };
  }

  async function saveRecording(payload) {
    const key = `${payload.card_id}__${payload.lang}`;
    const prevLocal = (await idbGetAll(STORE_REC).catch(() => [])).find((r) => r.key === key);
    const localRow = {
      key,
      card_id: payload.card_id,
      lang: payload.lang,
      speaker_name: payload.speaker_name,
      mime_type: payload.mime_type,
      audio_data: payload.audio_data,
      duration_sec: payload.duration_sec,
      take_count: (prevLocal ? Number(prevLocal.take_count) || 1 : 0) + 1,
      updated_at: new Date().toISOString(),
    };

    // Try Cloud first
    try {
      const res = await fetch("/api/recordings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.ok && json.mode === "cloud" && json.row) {
          syncMode = "cloud";
          const saved = { ...json.row, key };
          await idbPut(STORE_REC, saved).catch(() => {});
          return { ok: true, mode: "cloud", row: saved };
        }
      } else {
        const errJson = await res.json().catch(() => ({}));
        if (errJson.error && syncMode === "cloud") {
          return { ok: false, error: errJson.error };
        }
      }
    } catch {}

    // Local IndexedDB fallback
    await idbPut(STORE_REC, localRow);
    return { ok: true, mode: "local", row: localRow };
  }

  async function deleteRecording(cardId, lang) {
    const key = `${cardId}__${lang}`;
    try {
      await fetch(`/api/recordings?card_id=${encodeURIComponent(cardId)}&lang=${encodeURIComponent(lang)}`, {
        method: "DELETE",
      });
    } catch {}
    await idbDelete(STORE_REC, key).catch(() => {});
    return { ok: true };
  }

  async function addCustomCard(card) {
    const newCard = {
      id: `custom-${Date.now()}`,
      icon: card.icon || "🎁",
      th: card.th,
      mm: card.mm,
      pron_th: card.pron_th || "",
      pron_mm: card.pron_mm || "",
      note: card.note || "",
      created_at: new Date().toISOString(),
    };
    try {
      const res = await fetch("/api/cards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newCard),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.ok && json.row) {
          await idbPut(STORE_CARDS, json.row).catch(() => {});
          return { ok: true, mode: "cloud", card: json.row };
        }
      }
    } catch {}
    await idbPut(STORE_CARDS, newCard);
    return { ok: true, mode: "local", card: newCard };
  }

  window.VoiceStudioDB = {
    loadAll,
    saveRecording,
    deleteRecording,
    addCustomCard,
    getMode: () => syncMode,
  };
})();
