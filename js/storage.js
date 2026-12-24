// Dual-Mode Storage V2: Cloud (Supabase via Vercel API) + IndexedDB Fallback
// Supports: Projects (active + saved archive), Unlimited Students per project, Recordings per (project, student, card, lang), Custom Cards
(function () {
  const DB_NAME = "blessing_voice_studio_db_v2";
  const STORES = ["projects", "students", "recordings", "custom_cards"];

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const name of STORES) {
          if (!db.objectStoreNames.contains(name)) {
            const keyPath = name === "recordings" ? "key" : "id";
            db.createObjectStore(name, { keyPath });
          }
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGetAll(store) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readonly");
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbPut(store, obj) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).put(obj);
      tx.oncomplete = () => resolve(obj);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbDelete(store, key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  function recKey(projectId, studentId, cardId, lang) {
    return `${projectId}__${studentId}__${cardId}__${lang}`;
  }

  const DEFAULT_PROJECT = {
    id: "proj-default",
    name: "โปรเจกต์ที่ 1: การ์ดคำอวยพร 2027",
    status: "active",
    created_at: new Date().toISOString(),
  };

  let syncMode = "local";

  async function loadAll() {
    let needsUpgrade = false;
    try {
      const [projRes, stuRes, recRes, cardRes] = await Promise.all([
        fetch("/api/projects", { cache: "no-store" }),
        fetch("/api/students", { cache: "no-store" }),
        fetch("/api/recordings", { cache: "no-store" }),
        fetch("/api/cards", { cache: "no-store" }),
      ]);

      if (recRes.ok) {
        const recJson = await recRes.json();
        if (recJson.mode === "cloud") {
          syncMode = "cloud";
          const projJson = projRes.ok ? await projRes.json() : { rows: [] };
          const stuJson = stuRes.ok ? await stuRes.json() : { rows: [] };
          const cardJson = cardRes.ok ? await cardRes.json() : { rows: [] };
          needsUpgrade = Boolean(projJson.needsUpgrade || stuJson.needsUpgrade || recJson.needsUpgrade);

          let projects = Array.isArray(projJson.rows) && projJson.rows.length > 0 ? projJson.rows : [DEFAULT_PROJECT];
          let students = Array.isArray(stuJson.rows) ? stuJson.rows : [];
          let customCards = Array.isArray(cardJson.rows) ? cardJson.rows : [];
          let recordingsMap = {};

          for (const r of recJson.rows || []) {
            const pId = r.project_id || "proj-default";
            const sId = r.student_id || "default";
            const key = recKey(pId, sId, r.card_id, r.lang);
            recordingsMap[key] = { ...r, project_id: pId, student_id: sId, key };
          }

          return { mode: "cloud", needsUpgrade, projects, students, recordingsMap, customCards };
        }
      }
    } catch {}

    // Local IndexedDB fallback
    syncMode = "local";
    let projects = await idbGetAll("projects").catch(() => []);
    if (projects.length === 0) {
      projects = [DEFAULT_PROJECT];
      await idbPut("projects", DEFAULT_PROJECT).catch(() => {});
    }
    const students = await idbGetAll("students").catch(() => []);
    const customCards = await idbGetAll("custom_cards").catch(() => []);
    const recs = await idbGetAll("recordings").catch(() => []);
    const recordingsMap = {};
    for (const r of recs) recordingsMap[r.key] = r;
    return { mode: "local", needsUpgrade: false, projects, students, recordingsMap, customCards };
  }

  async function addStudent(projectId, name, avatar) {
    const newStu = {
      id: `stu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      project_id: projectId,
      name: name.trim(),
      avatar: avatar || "🎓",
      created_at: new Date().toISOString(),
    };
    try {
      const res = await fetch("/api/students", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newStu),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.ok && json.row) {
          await idbPut("students", json.row).catch(() => {});
          return { ok: true, mode: "cloud", row: json.row };
        }
      } else {
        const err = await res.json().catch(() => ({}));
        if (syncMode === "cloud" && err.error) return { ok: false, error: err.error };
      }
    } catch {}
    await idbPut("students", newStu);
    return { ok: true, mode: "local", row: newStu };
  }

  async function deleteStudent(studentId) {
    try {
      await fetch(`/api/students?id=${encodeURIComponent(studentId)}`, { method: "DELETE" });
    } catch {}
    await idbDelete("students", studentId).catch(() => {});
    return { ok: true };
  }

  async function saveAndNewProject(archiveProjectId, newName) {
    const newId = `proj-${Date.now()}`;
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_and_new",
          archive_project_id: archiveProjectId,
          new_id: newId,
          new_name: newName,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.ok && json.row) {
          return { ok: true, mode: "cloud", row: json.row };
        }
      } else {
        const err = await res.json().catch(() => ({}));
        if (syncMode === "cloud" && err.error) return { ok: false, error: err.error };
      }
    } catch {}

    // Local fallback
    const allP = await idbGetAll("projects").catch(() => []);
    const oldP = allP.find((p) => p.id === archiveProjectId);
    if (oldP) {
      await idbPut("projects", { ...oldP, status: "saved", saved_at: new Date().toISOString() }).catch(() => {});
    }
    const created = { id: newId, name: newName, status: "active", created_at: new Date().toISOString() };
    await idbPut("projects", created).catch(() => {});
    return { ok: true, mode: "local", row: created };
  }

  async function saveRecording(payload) {
    const key = recKey(payload.project_id, payload.student_id, payload.card_id, payload.lang);
    const localRow = { ...payload, key, take_count: 1, updated_at: new Date().toISOString() };
    try {
      const res = await fetch("/api/recordings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.ok && json.mode === "cloud" && json.row) {
          const saved = { ...json.row, key };
          await idbPut("recordings", saved).catch(() => {});
          return { ok: true, mode: "cloud", row: saved };
        }
      } else {
        const err = await res.json().catch(() => ({}));
        if (syncMode === "cloud" && err.error) return { ok: false, error: err.error };
      }
    } catch {}
    await idbPut("recordings", localRow);
    return { ok: true, mode: "local", row: localRow };
  }

  async function deleteRecording(projectId, studentId, cardId, lang) {
    const key = recKey(projectId, studentId, cardId, lang);
    try {
      await fetch(
        `/api/recordings?project_id=${encodeURIComponent(projectId)}&student_id=${encodeURIComponent(studentId)}&card_id=${encodeURIComponent(cardId)}&lang=${encodeURIComponent(lang)}`,
        { method: "DELETE" }
      );
    } catch {}
    await idbDelete("recordings", key).catch(() => {});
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
          await idbPut("custom_cards", json.row).catch(() => {});
          return { ok: true, mode: "cloud", card: json.row };
        }
      }
    } catch {}
    await idbPut("custom_cards", newCard);
    return { ok: true, mode: "local", card: newCard };
  }

  window.VoiceStudioDB = {
    loadAll,
    addStudent,
    deleteStudent,
    saveAndNewProject,
    saveRecording,
    deleteRecording,
    addCustomCard,
    recKey,
  };
})();
