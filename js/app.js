// Blessing Voice Studio V2 — Projects + Unlimited Students + Thai/Burmese AI TTS + Cloud Voice Recorder
(function () {
  const LAST_PROJECT_KEY = "bvs_last_project_id";
  const LAST_STUDENT_KEY = "bvs_last_student_id";
  const AVATARS = ["🎓", "👩‍🎓", "👨‍🎓", "😊", "🌟", "🎤", "🎧", "🌸", "🦁", "🐰"];

  const state = {
    tab: "studio", // "studio" | "history"
    mode: "loading",
    needsUpgrade: false,
    projects: [],
    activeProjectId: localStorage.getItem(LAST_PROJECT_KEY) || "proj-default",
    students: [],
    selectedStudentId: localStorage.getItem(LAST_STUDENT_KEY) || "",
    cards: [...(window.DEFAULT_BLESSING_CARDS || [])],
    selectedCardId: (window.DEFAULT_BLESSING_CARDS && window.DEFAULT_BLESSING_CARDS[0]?.id) || "card-01",
    recordings: {},
    recordingLang: null,
    recordingSec: 0,
    drafts: { th: null, mm: null },
    savingLang: null,
    playingAi: null,
    modal: null, // null | "add-student" | "new-project" | "add-card"
    pickedAvatar: "🎓",
    historyFilter: "all", // "all" | "recorded" | "missing"
    historyStudentFilter: "all", // "all" | student_id
    linkCopied: false,
    micError: "",
  };

  let mediaRecorder = null;
  let mediaStream = null;
  let recordedChunks = [];
  let recordTimer = null;
  let recordStartTs = 0;
  let aiAudioEl = null;
  let pairAudioEl = null;

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove("show"), 2800);
  }

  function formatDateTime(iso) {
    if (!iso) return "-";
    try {
      return new Date(iso).toLocaleString("th-TH", {
        day: "2-digit",
        month: "short",
        year: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return iso;
    }
  }

  function isInAppBrowser() {
    const ua = navigator.userAgent || "";
    return /Line\/|LIFF|FBAN|FBAV|FB_IAB|Messenger|Instagram|MicroMessenger|WeChat|Zalo|TikTok|BytedanceWebview|;\s*wv\)|WebView|MiuiBrowser|HeyTapBrowser|VivoBrowser|OppoBrowser|HuaweiBrowser|UCBrowser/i.test(ua);
  }

  function isAndroid() {
    return /Android/i.test(navigator.userAgent || "");
  }

  function isMobile() {
    return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
  }

  function getChromeIntentUrl() {
    try {
      const u = new URL(window.location.href);
      return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.replace(":", "")};package=com.android.chrome;end`;
    } catch {
      return "intent://blessing-voice-studio.vercel.app/#Intent;scheme=https;package=com.android.chrome;end";
    }
  }

  function openInChrome() {
    if (isAndroid()) {
      window.location.href = getChromeIntentUrl();
      setTimeout(() => copyCurrentUrl(), 1200);
    } else {
      copyCurrentUrl();
    }
  }

  function copyCurrentUrl() {
    const url = window.location.href;
    const onDone = () => {
      state.linkCopied = true;
      render();
      showToast("✅ ก๊อปปี้ลิงก์แล้ว! นำไปวางเปิดใน Chrome / Safari ได้เลย");
      setTimeout(() => { state.linkCopied = false; render(); }, 3500);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(onDone).catch(() => fallbackCopy(url, onDone));
    } else {
      fallbackCopy(url, onDone);
    }
  }

  function fallbackCopy(text, cb) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      cb();
    } catch {
      window.prompt("ก๊อปปี้ลิงก์นี้แล้วเปิดใน Chrome / Safari ครับ:", text);
    }
  }

  // ==================== Helpers ====================
  function getActiveProject() {
    return state.projects.find((p) => p.id === state.activeProjectId) || state.projects[0] || {
      id: "proj-default",
      name: "โปรเจกต์ที่ 1: การ์ดคำอวยพร 2027",
      status: "active",
    };
  }

  function getProjectStudents() {
    const proj = getActiveProject();
    return state.students.filter((s) => (s.project_id || "proj-default") === proj.id);
  }

  function getSelectedStudent() {
    const list = getProjectStudents();
    return list.find((s) => s.id === state.selectedStudentId) || list[0] || null;
  }

  function getSelectedCard() {
    return state.cards.find((c) => c.id === state.selectedCardId) || state.cards[0];
  }

  function getRec(cardId, lang, studentIdOverride) {
    const proj = getActiveProject();
    const stuId = studentIdOverride || getSelectedStudent()?.id || "default";
    return state.recordings[window.VoiceStudioDB.recKey(proj.id, stuId, cardId, lang)] || null;
  }

  function getProjectRecordings() {
    const proj = getActiveProject();
    return Object.values(state.recordings).filter((r) => (r.project_id || "proj-default") === proj.id);
  }

  function getStudentRecCount(studentId) {
    const proj = getActiveProject();
    return Object.values(state.recordings).filter(
      (r) => (r.project_id || "proj-default") === proj.id && r.student_id === studentId
    ).length;
  }

  // ==================== AI TTS & Playback ====================
  function stopAllAudio() {
    if (aiAudioEl) { try { aiAudioEl.pause(); aiAudioEl.currentTime = 0; } catch {} aiAudioEl = null; }
    if (pairAudioEl) { try { pairAudioEl.pause(); pairAudioEl.currentTime = 0; } catch {} pairAudioEl = null; }
    if ("speechSynthesis" in window) { try { window.speechSynthesis.cancel(); } catch {} }
    state.playingAi = null;
  }

  async function playAiVoice(lang, text, rate = 1.0) {
    stopAllAudio();
    if (!text) return;
    state.playingAi = lang;
    render();

    const apiLang = lang === "th" ? "th" : "my";
    try {
      const res = await fetch(`/api/tts?lang=${apiLang}&text=${encodeURIComponent(text)}`);
      if (!res.ok) throw new Error("TTS API error");
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      aiAudioEl = new Audio(objUrl);
      aiAudioEl.playbackRate = rate;
      aiAudioEl.onended = () => { URL.revokeObjectURL(objUrl); state.playingAi = null; render(); };
      aiAudioEl.onerror = () => { URL.revokeObjectURL(objUrl); fallbackBrowserTTS(lang, text, rate); };
      await aiAudioEl.play();
    } catch {
      fallbackBrowserTTS(lang, text, rate);
    }
  }

  function fallbackBrowserTTS(lang, text, rate) {
    if (!("speechSynthesis" in window)) { state.playingAi = null; render(); return; }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === "th" ? "th-TH" : "my-MM";
    u.rate = rate;
    u.onend = () => { state.playingAi = null; render(); };
    u.onerror = () => { state.playingAi = null; render(); };
    window.speechSynthesis.speak(u);
  }

  function playPairSequential(cardId, studentId) {
    stopAllAudio();
    const recTh = getRec(cardId, "th", studentId);
    const recMm = getRec(cardId, "mm", studentId);
    const queue = [];
    if (recTh && recTh.audio_data) queue.push({ label: "ไทย", src: recTh.audio_data });
    if (recMm && recMm.audio_data) queue.push({ label: "พม่า", src: recMm.audio_data });
    if (queue.length === 0) { showToast("ยังไม่มีเสียงที่บันทึกไว้"); return; }

    let idx = 0;
    const playNext = () => {
      if (idx >= queue.length) { pairAudioEl = null; return; }
      const item = queue[idx++];
      showToast(`▶️ กำลังเล่นเสียง${item.label}...`);
      pairAudioEl = new Audio(item.src);
      pairAudioEl.onended = () => setTimeout(playNext, 350);
      pairAudioEl.play().catch(() => {});
    };
    playNext();
  }

  // ==================== Voice Recording ====================
  function pickMimeType() {
    const list = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/ogg"];
    for (const m of list) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) return m;
    }
    return "";
  }

  function createSafeRecorder(stream, mimeType) {
    const attempts = [];
    if (mimeType) {
      attempts.push({ mimeType, audioBitsPerSecond: 32000 });
      attempts.push({ mimeType });
    }
    attempts.push(undefined);
    let lastErr = null;
    for (const opts of attempts) {
      try {
        return opts ? new MediaRecorder(stream, opts) : new MediaRecorder(stream);
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error("MediaRecorder unsupported");
  }

  function explainMicError(err) {
    const name = err?.name || "";
    const msg = err?.message || "";
    if (!window.isSecureContext) {
      return "⚠️ ต้องเปิดผ่านลิงก์ https:// เท่านั้นจึงจะใช้ไมค์ได้";
    }
    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
      return "⚠️ เบราว์เซอร์บล็อกไมค์ไว้ — กดรูปแม่กุญแจ/ตั้งค่าข้างช่องเว็บด้านบน → อนุญาตไมโครโฟน (Allow) แล้วลองใหม่ครับ";
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      return "⚠️ ไม่พบไมโครโฟนในเครื่องนี้ (กรุณาเสียบไมค์/หูฟัง หรือเปิดไมค์ในตั้งค่าเครื่องครับ)";
    }
    if (name === "NotReadableError" || name === "TrackStartError") {
      return "⚠️ ไมโครโฟนถูกแอปอื่นใช้งานอยู่ กรุณาปิดแอปอื่นที่ใช้ไมค์แล้วลองใหม่ครับ";
    }
    return `⚠️ เปิดไมค์ไม่สำเร็จ (${name || "Error"}${msg ? ": " + msg : ""})`;
  }

  async function toggleRecord(lang) {
    const stu = getSelectedStudent();
    if (!stu) {
      state.modal = "add-student";
      render();
      showToast("👆 กรุณาเพิ่มชื่อนักเรียนก่อนอัดเสียงครับ");
      return;
    }
    if (state.recordingLang === lang) { stopRecording(); return; }
    if (state.recordingLang && state.recordingLang !== lang) stopRecording();

    stopAllAudio();
    state.micError = "";
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const m = !window.isSecureContext
        ? "⚠️ ต้องเปิดผ่าน https:// เท่านั้นจึงจะอัดเสียงได้ครับ"
        : "⚠️ เบราว์เซอร์นี้ไม่รองรับการอัดเสียง (กรุณากดปุ่ม 'เปิดใน Chrome' ด้านบนครับ)";
      state.micError = m;
      render();
      showToast(m);
      return;
    }

    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch (firstErr) {
      try {
        mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (err) {
        cleanupStream();
        state.recordingLang = null;
        state.micError = explainMicError(err);
        render();
        showToast(state.micError);
        return;
      }
    }

    try {
      const mimeType = pickMimeType();
      mediaRecorder = createSafeRecorder(mediaStream, mimeType);
      recordedChunks = [];

      mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) recordedChunks.push(e.data); };
      mediaRecorder.onstop = () => {
        const finalMime = mediaRecorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(recordedChunks, { type: finalMime });
        const durSec = Math.max(0.5, (Date.now() - recordStartTs) / 1000);
        const reader = new FileReader();
        reader.onloadend = () => {
          state.drafts[lang] = { dataUrl: reader.result, mimeType: finalMime, durationSec: Number(durSec.toFixed(1)) };
          state.recordingLang = null;
          state.recordingSec = 0;
          cleanupStream();
          render();
          showToast("✅ อัดเสียงเสร็จแล้ว! ลองฟังแล้วกดปุ่มบันทึกได้เลย");
        };
        reader.readAsDataURL(blob);
      };

      recordStartTs = Date.now();
      state.recordingLang = lang;
      state.recordingSec = 0;
      try { mediaRecorder.start(200); } catch { mediaRecorder.start(); }
      render();

      clearInterval(recordTimer);
      recordTimer = setInterval(() => {
        state.recordingSec = Number(((Date.now() - recordStartTs) / 1000).toFixed(1));
        const el = document.getElementById(`rec-timer-${lang}`);
        if (el) el.textContent = `${state.recordingSec.toFixed(1)} วิ`;
        if (state.recordingSec >= 45) stopRecording();
      }, 150);
    } catch (err) {
      cleanupStream();
      state.recordingLang = null;
      state.micError = explainMicError(err);
      render();
      showToast(state.micError);
    }
  }

  function stopRecording() {
    clearInterval(recordTimer);
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      try { mediaRecorder.stop(); } catch {}
    } else {
      cleanupStream();
      state.recordingLang = null;
      render();
    }
  }

  function cleanupStream() {
    if (mediaStream) { mediaStream.getTracks().forEach((t) => t.stop()); mediaStream = null; }
  }

  async function saveDraft(lang) {
    const proj = getActiveProject();
    const stu = getSelectedStudent();
    const card = getSelectedCard();
    const draft = state.drafts[lang];
    if (!stu || !card || !draft) return;

    state.savingLang = lang;
    render();

    const res = await window.VoiceStudioDB.saveRecording({
      project_id: proj.id,
      student_id: stu.id,
      card_id: card.id,
      lang,
      speaker_name: stu.name,
      mime_type: draft.mimeType,
      audio_data: draft.dataUrl,
      duration_sec: draft.durationSec,
    });

    state.savingLang = null;
    if (!res.ok) {
      render();
      showToast(`❌ ${res.error || "บันทึกไม่สำเร็จ"}`);
      return;
    }

    state.mode = res.mode;
    const key = window.VoiceStudioDB.recKey(proj.id, stu.id, card.id, lang);
    state.recordings[key] = res.row;
    state.drafts[lang] = null;
    render();
    showToast(`☁️ บันทึกเสียงของ "${stu.name}" (${lang === "th" ? "ไทย" : "พม่า"}) เรียบร้อย!`);
  }

  async function deleteSaved(studentId, cardId, lang) {
    if (!confirm(`ต้องการลบเสียง${lang === "th" ? "ภาษาไทย" : "ภาษาพม่า"}รายการนี้ใช่ไหมครับ?`)) return;
    const proj = getActiveProject();
    await window.VoiceStudioDB.deleteRecording(proj.id, studentId, cardId, lang);
    delete state.recordings[window.VoiceStudioDB.recKey(proj.id, studentId, cardId, lang)];
    render();
    showToast("🗑️ ลบเสียงบันทึกเรียบร้อยแล้ว");
  }

  function downloadAudio(studentId, cardId, lang) {
    const rec = getRec(cardId, lang, studentId);
    const card = state.cards.find((c) => c.id === cardId);
    if (!rec || !rec.audio_data) return;
    const ext = (rec.mime_type || "").includes("mp4") ? "m4a" : (rec.mime_type || "").includes("ogg") ? "ogg" : "webm";
    const safeStu = (rec.speaker_name || "student").replace(/[^\u0E00-\u0E7F\u1000-\u109Fa-zA-Z0-9]+/g, "_");
    const safeCard = (card?.id || cardId);
    const a = document.createElement("a");
    a.href = rec.audio_data;
    a.download = `${safeStu}-${safeCard}-${lang}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast("⬇️ กำลังดาวน์โหลดไฟล์เสียง...");
  }

  // ==================== Render UI ====================
  function renderInAppBanner() {
    if (!isInAppBrowser() && !state.micError) return "";
    return `
      <div class="inapp-banner">
        <h4>🎤 ${state.micError ? esc(state.micError) : "เปิดผ่าน LINE / แอปแชท จะกดอัดเสียงไม่ได้"}</h4>
        <p>
          กรุณากดปุ่มด้านล่างเพื่อเปิดด้วย <strong>Google Chrome / Safari</strong> จะใช้งานไมโครโฟนได้ทันทีครับ<br/>
          <span class="mm" style="color:#0f766e; font-weight:700;">မိုက်ခရိုဖုန်းသုံးရန် Chrome ဖြင့်ဖွင့်ပါ — အောက်ပါခလုတ်ကိုနှိပ်ပါ</span>
        </p>
        <div class="action-row">
          <a href="${esc(getChromeIntentUrl())}" class="btn btn-blue" style="text-decoration:none; flex:1; min-width:190px;" data-action="open-chrome">
            🌐 เปิดใน Chrome ทันที (Chrome ဖြင့်ဖွင့်မည်)
          </a>
          <button type="button" class="btn ${state.linkCopied ? "btn-green" : "btn-gold"}" style="flex:1; min-width:180px;" data-action="copy-link">
            ${state.linkCopied ? "✅ ก๊อปปี้ลิงก์แล้ว!" : "📋 ก๊อปปี้ลิงก์ (လင့်ခ်ကူးယူမည်)"}
          </button>
        </div>
      </div>
    `;
  }

  function renderProjectAndStudentPanels() {
    const proj = getActiveProject();
    const projStudents = getProjectStudents();
    const activeStu = getSelectedStudent();
    const isSavedProj = proj.status === "saved";

    return `
      ${
        state.needsUpgrade
          ? `<div class="upgrade-banner">⚠️ กรุณารันคำสั่ง SQL ในไฟล์ <strong>supabase-upgrade-v2.sql</strong> บน Supabase SQL Editor 1 ครั้ง เพื่อเปิดใช้ระบบโปรเจกต์และเพิ่มชื่อนักเรียนบน Cloud ครับ</div>`
          : ""
      }

      <!-- Project Selector & Save/New Project -->
      <div class="panel-box">
        <div class="project-row">
          <div style="font-size:0.85rem; font-weight:800; color:#881337;">📁 โปรเจกต์:</div>
          <select class="project-select" id="projectSelect">
            ${state.projects
              .map(
                (p) =>
                  `<option value="${esc(p.id)}" ${p.id === proj.id ? "selected" : ""}>${p.status === "saved" ? "📦 [บันทึกแล้ว] " : "🟢 [กำลังทำ] "}${esc(p.name)}</option>`
              )
              .join("")}
          </select>
          <button type="button" class="btn btn-dark btn-sm" data-action="open-new-project">
            📦 เซฟโปรเจกต์นี้ &amp; ขึ้นโปรเจกต์ใหม่
          </button>
        </div>
        ${
          isSavedProj
            ? `<div style="margin-top:6px; font-size:0.78rem; color:#b45309; font-weight:700;">📦 โปรเจกต์นี้ถูกบันทึกเข้าคลังประวัติแล้ว (กดฟัง/ดาวน์โหลดหรืออัดเพิ่มได้ หรือเลือกโปรเจกต์ 🟢 กำลังทำ ด้านบน)</div>`
            : ""
        }
      </div>

      <!-- Student Roster Panel -->
      <div class="panel-box" style="border-color:#bfdbfe; background:#f8fbff;">
        <div class="project-row">
          <div>
            <div style="font-size:0.9rem; font-weight:800; color:#1e3a8a;">
              🎓 รายชื่อนักเรียนในโปรเจกต์นี้ (${projStudents.length} คน)
            </div>
            <div style="font-size:0.76rem; color:#475569;">
              เลือกชื่อนักเรียนก่อนอัดเสียง หรือกดเพิ่มชื่อใหม่ได้เรื่อยๆ ไม่จำกัด (<span class="mm">ကျောင်းသားအမည်ရွေးပါ / အသစ်ထည့်ပါ</span>)
            </div>
          </div>
          <button type="button" class="btn btn-pink" data-action="open-add-student">
            ➕ เพิ่มชื่อนักเรียน (အမည်ထည့်မည်)
          </button>
        </div>

        <div class="student-chips">
          ${
            projStudents.length === 0
              ? `<div style="font-size:0.84rem; color:#b91c1c; font-weight:700; padding:6px 2px;">
                   👆 ยังไม่มีรายชื่อนักเรียน — กดปุ่ม <strong>"➕ เพิ่มชื่อนักเรียน"</strong> ด้านขวาเพื่อเริ่มอัดเสียงได้เลยครับ
                 </div>`
              : projStudents
                  .map((s) => {
                    const cnt = getStudentRecCount(s.id);
                    const isAct = activeStu && activeStu.id === s.id;
                    return `
                      <button type="button" class="student-chip ${isAct ? "active" : ""}" data-action="select-student" data-id="${esc(s.id)}">
                        <span>${esc(s.avatar || "🎓")} ${esc(s.name)}</span>
                        <span class="cnt">${cnt} ไฟล์</span>
                      </button>
                    `;
                  })
                  .join("")
          }
        </div>
      </div>
    `;
  }

  function renderRecorderBox(card, lang) {
    const stu = getSelectedStudent();
    const isTh = lang === "th";
    const isRec = state.recordingLang === lang;
    const isSaving = state.savingLang === lang;
    const draft = state.drafts[lang];
    const saved = stu ? getRec(card.id, lang, stu.id) : null;

    return `
      <div class="inline-rec-col ${isTh ? "thai-col" : "mm-col"}">
        <div class="rec-title">
          <h3 style="font-size:0.88rem;">${isTh ? "🇹🇭 ไฟล์เสียงไทย" : "🇲🇲 ไฟล์เสียงพม่า"}</h3>
          <span class="pill ${saved ? "done" : ""}">${saved ? `✓ ครั้งที่ ${saved.take_count || 1}` : "ยังไม่อัด"}</span>
        </div>

        ${
          draft
            ? `
              <div class="draft-box" style="padding:9px;">
                <div style="font-size:0.78rem; font-weight:800; color:#92400e;">
                  🎧 เสียงที่เพิ่งอัด (${draft.durationSec} วิ) — กดฟังแล้วบันทึกได้เลย
                </div>
                <audio controls src="${draft.dataUrl}"></audio>
                <div class="action-row">
                  <button type="button" class="btn btn-green btn-sm" style="flex:1;" data-action="save-draft" data-lang="${lang}" ${isSaving ? "disabled" : ""}>
                    ${isSaving ? "⏳ กำลังบันทึก..." : saved ? "💾 เซฟทับของเดิม" : "💾 บันทึกเสียงนี้"}
                  </button>
                  <button type="button" class="btn btn-ghost btn-sm" data-action="clear-draft" data-lang="${lang}">✖</button>
                </div>
              </div>
            `
            : ""
        }

        ${
          saved
            ? `
              <div class="saved-box" style="padding:9px;">
                <div class="saved-meta" style="font-size:0.74rem;">
                  <span>👤 ${esc(saved.speaker_name)} (${Number(saved.duration_sec || 0).toFixed(1)} วิ)</span>
                  <span>🕒 ${esc(formatDateTime(saved.updated_at))}</span>
                </div>
                <audio controls src="${saved.audio_data}"></audio>
                <div class="action-row">
                  <button type="button" class="btn btn-ghost btn-sm" data-action="download-audio" data-stu="${esc(stu.id)}" data-card="${esc(card.id)}" data-lang="${lang}">⬇️ โหลด</button>
                  <button type="button" class="btn btn-danger btn-sm" data-action="delete-saved" data-stu="${esc(stu.id)}" data-card="${esc(card.id)}" data-lang="${lang}">🗑️ ลบ</button>
                </div>
              </div>
            `
            : !draft
            ? `<div style="font-size:0.76rem; color:#64748b; text-align:center; padding:4px 0;">กดปุ่ม "${isTh ? "🎙️ กดอัดเสียงไทย" : "🎙️ กดอัดเสียงพม่า"}" ด้านบนได้เลยครับ</div>`
            : ""
        }
      </div>
    `;
  }

  function renderStudio() {
    const card = getSelectedCard();
    const stu = getSelectedStudent();
    const cardIdx = state.cards.findIndex((c) => c.id === card.id);
    const hasTh = stu ? Boolean(getRec(card.id, "th", stu.id)) : false;
    const hasMm = stu ? Boolean(getRec(card.id, "mm", stu.id)) : false;

    return `
      <div class="section-head">
        <h2>1. เลือกแผ่นการ์ดคำอวยพร (${state.cards.length} แผ่น) ${stu ? `— สถานะของ ${esc(stu.name)}` : ""}</h2>
        <button type="button" class="btn btn-sm btn-pink" data-action="open-add-card">➕ เพิ่มการ์ดใหม่</button>
      </div>

      <div class="card-strip">
        ${state.cards
          .map((c, idx) => {
            const cTh = stu ? Boolean(getRec(c.id, "th", stu.id)) : false;
            const cMm = stu ? Boolean(getRec(c.id, "mm", stu.id)) : false;
            return `
              <button type="button" class="mini-card ${c.id === card.id ? "selected" : ""}" data-action="select-card" data-id="${esc(c.id)}">
                <div class="mini-top">
                  <span class="mini-num">#${idx + 1}</span>
                  <span style="font-size:1.1rem;">${esc(c.icon || "🎁")}</span>
                </div>
                <div class="mini-th">${esc(c.th)}</div>
                <div class="mini-pills">
                  <span class="pill ${cTh ? "done" : ""}">🇹🇭 ${cTh ? "✓" : "รอ"}</span>
                  <span class="pill ${cMm ? "done" : ""}">🇲🇲 ${cMm ? "✓" : "รอ"}</span>
                </div>
              </button>
            `;
          })
          .join("")}
      </div>

      <div class="blessing-stage" style="overflow:visible;">
        <div class="lights-bar">🔴 🟡 🟢 🔵 🟡 🔴 🟢 🟡 🔴</div>
        <div class="blessing-paper">
          <div class="sticky-prompt">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; gap:6px; flex-wrap:wrap;">
              <span class="mini-num">${esc(card.icon || "🎁")} การ์ด ${cardIdx + 1}/${state.cards.length} ${stu ? `• ${esc(stu.avatar || "🎓")} ${esc(stu.name)}` : ""}</span>
              <div style="display:flex; gap:5px;">
                <button type="button" class="btn btn-ghost btn-sm" data-action="prev-card">◀</button>
                <button type="button" class="btn btn-ghost btn-sm" data-action="next-card">▶</button>
              </div>
            </div>

            <div class="card-thai">${esc(card.th)}</div>
            <div class="card-mm mm">${esc(card.mm)}</div>

            ${
              card.pron_th || card.pron_mm
                ? `
                  <div class="pron-box" style="margin-bottom:8px; padding:6px 10px;">
                    ${card.pron_th ? `<div class="pron-th">🗣️ ${esc(card.pron_th)}</div>` : ""}
                    ${card.pron_mm ? `<div class="pron-mm mm">🇲🇲 ${esc(card.pron_mm)}</div>` : ""}
                  </div>
                `
                : ""
            }

            <div class="ai-bar" style="margin-top:4px; gap:6px;">
              <button type="button" class="btn btn-ghost btn-sm" data-action="play-ai" data-lang="th" data-rate="1">
                ${state.playingAi === "th" ? "🔊 อ่านไทย..." : "🔊 AI ไทย"}
              </button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="play-ai" data-lang="mm" data-rate="1">
                ${state.playingAi === "mm" ? "🔊 อ่านพม่า..." : "🔊 AI พม่า"}
              </button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="play-ai" data-lang="mm" data-rate="0.78">🐢 ช้าๆ</button>
              ${
                stu && (hasTh || hasMm)
                  ? `<button type="button" class="btn btn-dark btn-sm" data-action="play-pair" data-stu="${esc(stu.id)}" data-card="${esc(card.id)}">▶️ ฟังคู่</button>`
                  : ""
              }
            </div>

            <div class="quick-rec-row">
              <button
                type="button"
                class="btn quick-rec-btn ${state.recordingLang === "th" ? "recording" : "btn-blue"}"
                data-action="toggle-rec"
                data-lang="th"
              >
                ${
                  state.recordingLang === "th"
                    ? `⏹️ หยุดอัดไทย (<span id="rec-timer-th">${state.recordingSec.toFixed(1)} วิ</span>)`
                    : hasTh
                    ? "🎙️ อัดไทยใหม่"
                    : "🎙️ กดอัดเสียงไทย"
                }
              </button>
              <button
                type="button"
                class="btn quick-rec-btn ${state.recordingLang === "mm" ? "recording" : "btn-teal"}"
                data-action="toggle-rec"
                data-lang="mm"
              >
                ${
                  state.recordingLang === "mm"
                    ? `⏹️ หยุดอัดพม่า (<span id="rec-timer-mm">${state.recordingSec.toFixed(1)} วิ</span>)`
                    : hasMm
                    ? "🎙️ อัดพม่าใหม่"
                    : "🎙️ กดอัดเสียงพม่า"
                }
              </button>
            </div>
          </div>

          <div class="inline-rec-bar" style="border-top:none; padding-top:4px; margin-top:4px;">
            ${renderRecorderBox(card, "th")}
            ${renderRecorderBox(card, "mm")}
          </div>
        </div>
      </div>
    `;
  }

  function renderHistory() {
    const projStudents = getProjectStudents();
    const projRecs = getProjectRecordings();

    // Include legacy/default student if any recordings exist under student_id="default"
    const stuList = [...projStudents];
    const hasLegacy = projRecs.some((r) => !stuList.some((s) => s.id === r.student_id));
    if (hasLegacy) {
      stuList.push({ id: "default", name: "เสียงบันทึกเดิม (ก่อนเพิ่มรายชื่อ)", avatar: "📁" });
    }

    const activeStuList =
      state.historyStudentFilter === "all"
        ? stuList
        : stuList.filter((s) => s.id === state.historyStudentFilter);

    return `
      <div class="section-head">
        <h2>📜 ประวัติเสียงบันทึกในโปรเจกต์นี้ (${projRecs.length} ไฟล์)</h2>
        <div class="action-row">
          <button type="button" class="btn btn-sm btn-blue" data-action="refresh-cloud">🔄 รีเฟรช Cloud</button>
        </div>
      </div>

      <div class="panel-box" style="padding:10px 12px;">
        <div style="font-size:0.8rem; font-weight:800; color:#475569; margin-bottom:6px;">กรองตามชื่อนักเรียน:</div>
        <div class="action-row">
          <button type="button" class="btn btn-sm ${state.historyStudentFilter === "all" ? "btn-dark" : "btn-ghost"}" data-action="set-stu-filter" data-stu="all">
            👥 นักเรียนทุกคน (${stuList.length})
          </button>
          ${stuList
            .map(
              (s) => `
                <button type="button" class="btn btn-sm ${state.historyStudentFilter === s.id ? "btn-blue" : "btn-ghost"}" data-action="set-stu-filter" data-stu="${esc(s.id)}">
                  ${esc(s.avatar || "🎓")} ${esc(s.name)} (${getStudentRecCount(s.id)})
                </button>
              `
            )
            .join("")}
        </div>
      </div>

      <div class="history-list">
        ${
          activeStuList.length === 0
            ? `<div class="history-item" style="text-align:center; color:#64748b;">ยังไม่มีรายชื่อนักเรียนหรือเสียงที่บันทึกไว้ในโปรเจกต์นี้</div>`
            : activeStuList
                .map((stu) => {
                  const stuCards = state.cards.filter((c) => {
                    const hasTh = Boolean(getRec(c.id, "th", stu.id));
                    const hasMm = Boolean(getRec(c.id, "mm", stu.id));
                    return hasTh || hasMm;
                  });
                  return `
                    <div class="history-item">
                      <div class="history-head" style="border-bottom:1.5px solid #f1f5f9; padding-bottom:8px;">
                        <div>
                          <div style="font-size:1.05rem; font-weight:800; color:#1e3a8a;">
                            ${esc(stu.avatar || "🎓")} ${esc(stu.name)}
                            <span class="pill done" style="margin-left:6px;">${getStudentRecCount(stu.id)} ไฟล์เสียง</span>
                          </div>
                        </div>
                        <div class="action-row">
                          ${
                            stu.id !== "default"
                              ? `<button type="button" class="btn btn-pink btn-sm" data-action="jump-student" data-stu="${esc(stu.id)}">🎙️ อัดเสียงเพิ่มให้ ${esc(stu.name)}</button>`
                              : ""
                          }
                          ${
                            stu.id !== "default"
                              ? `<button type="button" class="btn btn-danger btn-sm" data-action="delete-student" data-stu="${esc(stu.id)}">🗑️ ลบชื่อ</button>`
                              : ""
                          }
                        </div>
                      </div>

                      ${
                        stuCards.length === 0
                          ? `<div style="font-size:0.84rem; color:#64748b; padding:6px 0;">ยังไม่ได้บันทึกเสียงเลย — กดปุ่ม "🎙️ อัดเสียงเพิ่ม" ด้านบนครับ</div>`
                          : stuCards
                              .map((c) => {
                                const recTh = getRec(c.id, "th", stu.id);
                                const recMm = getRec(c.id, "mm", stu.id);
                                return `
                                  <div style="border:1.5px solid #e2e8f0; border-radius:12px; padding:10px; margin-top:8px; background:#fcfcfd;">
                                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
                                      <div>
                                        <strong style="color:#1d4ed8;">${esc(c.icon || "🎁")} ${esc(c.th)}</strong>
                                        <div class="mm" style="font-size:0.86rem; color:#334155;">${esc(c.mm)}</div>
                                      </div>
                                      <div class="action-row">
                                        <button type="button" class="btn btn-dark btn-sm" data-action="play-pair" data-stu="${esc(stu.id)}" data-card="${esc(c.id)}">▶️ เล่นคู่</button>
                                        ${
                                          stu.id !== "default"
                                            ? `<button type="button" class="btn btn-ghost btn-sm" data-action="jump-record" data-stu="${esc(stu.id)}" data-card="${esc(c.id)}">🎙️ อัดทับใหม่</button>`
                                            : ""
                                        }
                                      </div>
                                    </div>
                                    <div class="history-tracks">
                                      <div class="track-card ${recTh ? "has-audio" : ""}">
                                        <div style="font-size:0.78rem; font-weight:700; display:flex; justify-content:space-between;">
                                          <span>🇹🇭 เสียงไทย</span>
                                          <span>${recTh ? esc(formatDateTime(recTh.updated_at)) : "ยังไม่อัด"}</span>
                                        </div>
                                        ${
                                          recTh
                                            ? `<audio controls src="${recTh.audio_data}"></audio>
                                               <button type="button" class="btn btn-ghost btn-sm" data-action="download-audio" data-stu="${esc(stu.id)}" data-card="${esc(c.id)}" data-lang="th">⬇️ โหลดไฟล์</button>`
                                            : ""
                                        }
                                      </div>
                                      <div class="track-card ${recMm ? "has-audio" : ""}">
                                        <div style="font-size:0.78rem; font-weight:700; display:flex; justify-content:space-between;">
                                          <span>🇲🇲 เสียงพม่า</span>
                                          <span>${recMm ? esc(formatDateTime(recMm.updated_at)) : "ยังไม่อัด"}</span>
                                        </div>
                                        ${
                                          recMm
                                            ? `<audio controls src="${recMm.audio_data}"></audio>
                                               <button type="button" class="btn btn-ghost btn-sm" data-action="download-audio" data-stu="${esc(stu.id)}" data-card="${esc(c.id)}" data-lang="mm">⬇️ โหลดไฟล์</button>`
                                            : ""
                                        }
                                      </div>
                                    </div>
                                  </div>
                                `;
                              })
                              .join("")
                      }
                    </div>
                  `;
                })
                .join("")
        }
      </div>
    `;
  }

  function renderModals() {
    if (!state.modal) return "";

    if (state.modal === "add-student") {
      return `
        <div class="modal-backdrop" data-action="close-modal-bg">
          <div class="modal-box">
            <h3 style="margin:0 0 6px; font-size:1.1rem; font-weight:800;">🎓 เพิ่มชื่อนักเรียนใหม่</h3>
            <div class="mm" style="font-size:0.84rem; color:#0f766e; margin-bottom:12px;">ကျောင်းသားအမည်အသစ်ထည့်ပါ — ใส่ชื่อแล้วอัดเสียงได้เลย</div>
            <form id="addStudentForm">
              <div class="form-field">
                <label>ชื่อนักเรียน (ไทย / พม่า / อังกฤษ) *</label>
                <input type="text" name="name" required autofocus placeholder="เช่น น้องตินติน, พี่ไพบูลย์, ซอโมทู..." />
              </div>
              <div class="form-field">
                <label>เลือกไอคอนประจำตัว</label>
                <div class="avatar-pick">
                  ${AVATARS.map(
                    (av) =>
                      `<button type="button" class="avatar-btn ${state.pickedAvatar === av ? "active" : ""}" data-action="pick-avatar" data-av="${av}">${av}</button>`
                  ).join("")}
                </div>
              </div>
              <div class="action-row" style="margin-top:14px;">
                <button type="submit" class="btn btn-green" style="flex:1;">✅ เพิ่มชื่อ &amp; เริ่มอัดเสียง</button>
                <button type="button" class="btn btn-ghost" data-action="close-modal">ยกเลิก</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    if (state.modal === "new-project") {
      const proj = getActiveProject();
      const nextNum = state.projects.length + 1;
      return `
        <div class="modal-backdrop" data-action="close-modal-bg">
          <div class="modal-box">
            <h3 style="margin:0 0 8px; font-size:1.1rem; font-weight:800;">📦 บันทึกโปรเจกต์ปัจจุบัน &amp; ขึ้นโปรเจกต์ใหม่</h3>
            <p style="font-size:0.84rem; color:#475569; margin:0 0 12px; line-height:1.5;">
              โปรเจกต์ปัจจุบัน <strong>"${esc(proj.name)}"</strong> พร้อมรายชื่อนักเรียนและเสียงบันทึกทั้งหมดจะถูก <strong>เซฟเก็บเข้าคลังประวัติอย่างปลอดภัย</strong> (กลับมาเปิดดู/ฟังได้ตลอด) แล้วสร้างโปรเจกต์ใหม่สะอาดๆ ให้ทันทีครับ
            </p>
            <form id="newProjectForm">
              <div class="form-field">
                <label>ตั้งชื่อโปรเจกต์ใหม่ *</label>
                <input type="text" name="name" required autofocus value="โปรเจกต์ที่ ${nextNum}: รุ่นใหม่ (${new Date().toLocaleDateString("th-TH")})" />
              </div>
              <div class="action-row" style="margin-top:14px;">
                <button type="submit" class="btn btn-dark" style="flex:1;">📦 เซฟโปรเจกต์เดิม &amp; ขึ้นโปรเจกต์ใหม่</button>
                <button type="button" class="btn btn-ghost" data-action="close-modal">ยกเลิก</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    if (state.modal === "add-card") {
      return `
        <div class="modal-backdrop" data-action="close-modal-bg">
          <div class="modal-box">
            <h3 style="margin:0 0 12px; font-size:1.1rem; font-weight:800;">➕ เพิ่มการ์ดคำอวยพรใหม่</h3>
            <form id="addCardForm">
              <div class="form-field"><label>ไอคอน (Emoji)</label><input type="text" name="icon" value="🎁" maxlength="6" /></div>
              <div class="form-field"><label>ข้อความภาษาไทย *</label><textarea name="th" rows="2" required placeholder="เช่น ขอให้โชคดีตลอดปี"></textarea></div>
              <div class="form-field"><label>ข้อความภาษาพม่า *</label><textarea name="mm" class="mm" rows="2" required placeholder="เช่น တစ်နှစ်ပတ်လုံး ကံကောင်းပါစေ။"></textarea></div>
              <div class="form-field"><label>คำอ่านพม่าเป็นภาษาไทย (ไม่บังคับ)</label><input type="text" name="pron_th" /></div>
              <div class="form-field"><label>คำอ่านไทยเป็นภาษาพม่า (ไม่บังคับ)</label><input type="text" name="pron_mm" class="mm" /></div>
              <div class="action-row" style="margin-top:12px;">
                <button type="submit" class="btn btn-green" style="flex:1;">💾 เพิ่มการ์ดนี้</button>
                <button type="button" class="btn btn-ghost" data-action="close-modal">ยกเลิก</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }
    return "";
  }

  function render() {
    const projStudents = getProjectStudents();
    const projRecs = getProjectRecordings();

    document.getElementById("app").innerHTML = `
      <div class="wrap">
        <header class="top-header">
          <div class="top-row">
            <div>
              <h1>🎙️ สตูดิโออัดเสียงการ์ดคำอวยพร ไทย–พม่า</h1>
              <div class="sub">เพิ่มชื่อนักเรียนได้ไม่จำกัด • ฟังเสียง AI • อัดเสียงจริงไทย–พม่า • เซฟโปรเจกต์ขึ้นรุ่นใหม่ได้ตลอด</div>
            </div>
            <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
              <div class="sync-badge ${state.mode === "cloud" ? "cloud" : ""}">
                ${state.mode === "cloud" ? "☁️ Cloud Sync (แชร์ข้ามเครื่อง)" : state.mode === "loading" ? "⏳ กำลังโหลด..." : "📱 Local Mode"}
              </div>
              <a href="${esc(getChromeIntentUrl())}" class="sync-badge" style="cursor:pointer; color:#fff; font-family:inherit; text-decoration:none; background:rgba(37,99,235,0.85); border-color:rgba(147,197,253,0.7);" data-action="open-chrome">
                🌐 เปิดใน Chrome
              </a>
              <button type="button" class="sync-badge" style="cursor:pointer; color:#fff; font-family:inherit;" data-action="copy-link">
                ${state.linkCopied ? "✅ ก๊อปแล้ว" : "🔗 ก๊อปลิงก์แชร์"}
              </button>
            </div>
          </div>
          <div class="stats-strip">
            <span class="stat-chip">📁 ${state.projects.length} โปรเจกต์</span>
            <span class="stat-chip">🎓 นักเรียนในโปรเจกต์นี้ ${projStudents.length} คน</span>
            <span class="stat-chip">🎙️ เสียงที่บันทึกแล้ว ${projRecs.length} ไฟล์</span>
          </div>
        </header>

        ${renderInAppBanner()}
        ${renderProjectAndStudentPanels()}

        <nav class="tabs">
          <button type="button" class="tab-btn ${state.tab === "studio" ? "active" : ""}" data-action="set-tab" data-tab="studio">
            🎙️ ห้องอัดเสียงการ์ดคำอวยพร
          </button>
          <button type="button" class="tab-btn ${state.tab === "history" ? "active" : ""}" data-action="set-tab" data-tab="history">
            📜 ประวัติเสียงนักเรียนทุกคน (${projRecs.length} ไฟล์)
          </button>
        </nav>

        ${state.tab === "studio" ? renderStudio() : renderHistory()}
      </div>
      ${renderModals()}
    `;
  }

  // ==================== Event Delegation ====================
  document.addEventListener("change", (e) => {
    if (e.target && e.target.id === "projectSelect") {
      stopAllAudio();
      state.activeProjectId = e.target.value;
      localStorage.setItem(LAST_PROJECT_KEY, state.activeProjectId);
      const stus = getProjectStudents();
      state.selectedStudentId = stus[0]?.id || "";
      state.historyStudentFilter = "all";
      state.drafts = { th: null, mm: null };
      render();
      showToast(`📁 สลับมาที่ "${getActiveProject().name}"`);
    }
  });

  document.addEventListener("submit", async (e) => {
    if (e.target.id === "addStudentForm") {
      e.preventDefault();
      const fd = new FormData(e.target);
      const name = String(fd.get("name") || "").trim();
      if (!name) return;
      const proj = getActiveProject();
      const res = await window.VoiceStudioDB.addStudent(proj.id, name, state.pickedAvatar);
      if (!res.ok) { showToast(`❌ ${res.error || "เพิ่มชื่อไม่สำเร็จ"}`); return; }
      state.students.push(res.row);
      state.selectedStudentId = res.row.id;
      localStorage.setItem(LAST_STUDENT_KEY, res.row.id);
      state.modal = null;
      state.tab = "studio";
      render();
      showToast(`🎓 เพิ่มนักเรียน "${res.row.name}" เรียบร้อย! อัดเสียงได้เลยครับ`);
    } else if (e.target.id === "newProjectForm") {
      e.preventDefault();
      const fd = new FormData(e.target);
      const newName = String(fd.get("name") || "").trim();
      if (!newName) return;
      const oldProj = getActiveProject();
      const res = await window.VoiceStudioDB.saveAndNewProject(oldProj.id, newName);
      if (!res.ok) { showToast(`❌ ${res.error || "สร้างโปรเจกต์ใหม่ไม่สำเร็จ"}`); return; }
      const oldIdx = state.projects.findIndex((p) => p.id === oldProj.id);
      if (oldIdx >= 0) state.projects[oldIdx] = { ...state.projects[oldIdx], status: "saved", saved_at: new Date().toISOString() };
      state.projects.unshift(res.row);
      state.activeProjectId = res.row.id;
      localStorage.setItem(LAST_PROJECT_KEY, res.row.id);
      state.selectedStudentId = "";
      state.historyStudentFilter = "all";
      state.drafts = { th: null, mm: null };
      state.modal = null;
      state.tab = "studio";
      render();
      showToast(`🎉 เซฟโปรเจกต์เดิมแล้ว และเริ่ม "${res.row.name}" เรียบร้อย!`);
    } else if (e.target.id === "addCardForm") {
      e.preventDefault();
      const fd = new FormData(e.target);
      const res = await window.VoiceStudioDB.addCustomCard({
        icon: fd.get("icon"), th: fd.get("th"), mm: fd.get("mm"), pron_th: fd.get("pron_th"), pron_mm: fd.get("pron_mm"),
      });
      if (res.ok && res.card) {
        state.cards.push(res.card);
        state.selectedCardId = res.card.id;
        state.modal = null;
        state.tab = "studio";
        render();
        showToast("✅ เพิ่มการ์ดคำอวยพรใหม่เรียบร้อย!");
      }
    }
  });

  document.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.getAttribute("data-action");

    if (action === "close-modal-bg" && e.target === btn) { state.modal = null; render(); return; }
    if (action === "close-modal") { state.modal = null; render(); return; }
    if (action === "open-add-student") { state.modal = "add-student"; render(); return; }
    if (action === "open-new-project") { state.modal = "new-project"; render(); return; }
    if (action === "open-add-card") { state.modal = "add-card"; render(); return; }
    if (action === "pick-avatar") { state.pickedAvatar = btn.getAttribute("data-av") || "🎓"; render(); return; }
    if (action === "copy-link") { copyCurrentUrl(); return; }
    if (action === "open-chrome") {
      if (!isAndroid()) {
        e.preventDefault();
        copyCurrentUrl();
      }
      return;
    }

    if (action === "select-student") {
      stopAllAudio();
      state.selectedStudentId = btn.getAttribute("data-id");
      localStorage.setItem(LAST_STUDENT_KEY, state.selectedStudentId);
      state.drafts = { th: null, mm: null };
      render();
    } else if (action === "delete-student") {
      const sid = btn.getAttribute("data-stu");
      const stu = state.students.find((s) => s.id === sid);
      if (!confirm(`ต้องการลบชื่อ "${stu?.name || ""}" และเสียงทั้งหมดของนักเรียนคนนี้ใช่ไหมครับ?`)) return;
      await window.VoiceStudioDB.deleteStudent(sid);
      state.students = state.students.filter((s) => s.id !== sid);
      for (const k of Object.keys(state.recordings)) {
        if (state.recordings[k].student_id === sid) delete state.recordings[k];
      }
      if (state.selectedStudentId === sid) state.selectedStudentId = getProjectStudents()[0]?.id || "";
      render();
      showToast("🗑️ ลบรายชื่อนักเรียนเรียบร้อย");
    } else if (action === "set-tab") {
      state.tab = btn.getAttribute("data-tab") || "studio";
      render();
    } else if (action === "select-card") {
      stopAllAudio();
      state.selectedCardId = btn.getAttribute("data-id");
      state.drafts = { th: null, mm: null };
      render();
    } else if (action === "prev-card") {
      const i = state.cards.findIndex((c) => c.id === state.selectedCardId);
      state.selectedCardId = state.cards[(i - 1 + state.cards.length) % state.cards.length].id;
      state.drafts = { th: null, mm: null };
      render();
    } else if (action === "next-card") {
      const i = state.cards.findIndex((c) => c.id === state.selectedCardId);
      state.selectedCardId = state.cards[(i + 1) % state.cards.length].id;
      state.drafts = { th: null, mm: null };
      render();
    } else if (action === "play-ai") {
      const card = getSelectedCard();
      const lang = btn.getAttribute("data-lang");
      playAiVoice(lang, lang === "th" ? card.th : card.mm, Number(btn.getAttribute("data-rate") || 1));
    } else if (action === "play-pair") {
      playPairSequential(btn.getAttribute("data-card"), btn.getAttribute("data-stu"));
    } else if (action === "toggle-rec") {
      toggleRecord(btn.getAttribute("data-lang"));
    } else if (action === "save-draft") {
      saveDraft(btn.getAttribute("data-lang"));
    } else if (action === "clear-draft") {
      state.drafts[btn.getAttribute("data-lang")] = null;
      render();
    } else if (action === "delete-saved") {
      deleteSaved(btn.getAttribute("data-stu"), btn.getAttribute("data-card"), btn.getAttribute("data-lang"));
    } else if (action === "download-audio") {
      downloadAudio(btn.getAttribute("data-stu"), btn.getAttribute("data-card"), btn.getAttribute("data-lang"));
    } else if (action === "set-stu-filter") {
      state.historyStudentFilter = btn.getAttribute("data-stu") || "all";
      render();
    } else if (action === "jump-student") {
      state.selectedStudentId = btn.getAttribute("data-stu");
      localStorage.setItem(LAST_STUDENT_KEY, state.selectedStudentId);
      state.tab = "studio";
      render();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else if (action === "jump-record") {
      state.selectedStudentId = btn.getAttribute("data-stu");
      state.selectedCardId = btn.getAttribute("data-card");
      localStorage.setItem(LAST_STUDENT_KEY, state.selectedStudentId);
      state.tab = "studio";
      state.drafts = { th: null, mm: null };
      render();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else if (action === "refresh-cloud") {
      await hydrate();
      showToast("🔄 อัปเดตข้อมูลล่าสุดจาก Cloud เรียบร้อย");
    }
  });

  async function hydrate() {
    const data = await window.VoiceStudioDB.loadAll();
    state.mode = data.mode;
    state.needsUpgrade = Boolean(data.needsUpgrade);
    state.projects = data.projects || [];
    state.students = data.students || [];
    state.recordings = data.recordingsMap || {};

    if (!state.projects.some((p) => p.id === state.activeProjectId)) {
      const firstActive = state.projects.find((p) => p.status === "active") || state.projects[0];
      if (firstActive) state.activeProjectId = firstActive.id;
    }

    const projStus = getProjectStudents();
    if (!projStus.some((s) => s.id === state.selectedStudentId)) {
      state.selectedStudentId = projStus[0]?.id || "";
    }

    const defaults = [...(window.DEFAULT_BLESSING_CARDS || [])];
    const ids = new Set(defaults.map((c) => c.id));
    for (const cc of data.customCards || []) {
      if (!ids.has(cc.id)) defaults.push(cc);
    }
    state.cards = defaults;
    render();
  }

  render();
  hydrate();
})();
