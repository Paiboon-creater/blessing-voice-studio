// Blessing Voice Studio — Main App (Thai & Burmese AI TTS + Dual Voice Recorder + Cloud History)
(function () {
  const SPEAKER_KEY_TH = "bvs_speaker_th";
  const SPEAKER_KEY_MM = "bvs_speaker_mm";

  const state = {
    tab: "studio", // "studio" | "history"
    mode: "loading", // "loading" | "cloud" | "local"
    cards: [...(window.DEFAULT_BLESSING_CARDS || [])],
    selectedCardId: (window.DEFAULT_BLESSING_CARDS && window.DEFAULT_BLESSING_CARDS[0]?.id) || "card-01",
    recordings: {}, // { `${cardId}__th`: row, `${cardId}__mm`: row }
    speakerTh: localStorage.getItem(SPEAKER_KEY_TH) || "",
    speakerMm: localStorage.getItem(SPEAKER_KEY_MM) || "",
    recordingLang: null, // null | "th" | "mm"
    recordingSec: 0,
    drafts: { th: null, mm: null }, // { dataUrl, mimeType, durationSec }
    savingLang: null,
    playingAi: null, // null | "th" | "mm"
    showAddModal: false,
    historyFilter: "all", // "all" | "recorded" | "missing"
    linkCopied: false,
  };

  function isInAppBrowser() {
    const ua = navigator.userAgent || "";
    return /Line\/|FBAN|FBAV|FB_IAB|Messenger|Instagram|MicroMessenger|WeChat|Zalo|TikTok|BytedanceWebview|;\s*wv\)|MiuiBrowser/i.test(ua);
  }

  function isAndroid() {
    return /Android/i.test(navigator.userAgent || "");
  }

  function getChromeIntentUrl() {
    try {
      const u = new URL(window.location.href);
      return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.replace(":", "")};package=com.android.chrome;end`;
    } catch {
      return "intent://blessing-voice-studio.vercel.app/#Intent;scheme=https;package=com.android.chrome;end";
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

  function renderInAppBanner() {
    if (!isInAppBrowser()) return "";
    return `
      <div class="inapp-banner">
        <h4>🎤 เปิดผ่าน LINE / แอปแชท จะกดอัดเสียงไม่ได้</h4>
        <p>
          กรุณาเปิดด้วย <strong>Chrome / Safari</strong> เพื่อใช้ไมโครโฟนอัดเสียงได้ครับ<br/>
          <span class="mm" style="color:#0f766e; font-weight:700;">LINE / Messenger ထဲကနေ အသံသွင်းလို့မရပါ — Chrome ဖြင့်ဖွင့်ရန် အောက်ပါခလုတ်ကိုနှိပ်ပါ</span>
        </p>
        <div class="action-row">
          ${
            isAndroid()
              ? `<a href="${esc(getChromeIntentUrl())}" class="btn btn-blue" style="text-decoration:none; flex:1; min-width:190px;">
                   🌐 เปิดใน Chrome ทันที (Chrome ဖြင့်ဖွင့်မည်)
                 </a>`
              : ""
          }
          <button type="button" class="btn ${state.linkCopied ? "btn-green" : "btn-gold"}" style="flex:1; min-width:180px;" data-action="copy-link">
            ${state.linkCopied ? "✅ ก๊อปปี้ลิงก์แล้ว! ไปวางใน Safari / Chrome" : "📋 ก๊อปปี้ลิงก์ (လင့်ခ်ကူးယူမည်)"}
          </button>
        </div>
      </div>
    `;
  }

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
    showToast._t = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function formatDateTime(iso) {
    if (!iso) return "-";
    try {
      const d = new Date(iso);
      return d.toLocaleString("th-TH", {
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

  function getSelectedCard() {
    return state.cards.find((c) => c.id === state.selectedCardId) || state.cards[0];
  }

  function getRec(cardId, lang) {
    return state.recordings[`${cardId}__${lang}`] || null;
  }

  // ==================== AI TTS Playback ====================
  function stopAllAudio() {
    if (aiAudioEl) {
      try { aiAudioEl.pause(); aiAudioEl.currentTime = 0; } catch {}
      aiAudioEl = null;
    }
    if (pairAudioEl) {
      try { pairAudioEl.pause(); pairAudioEl.currentTime = 0; } catch {}
      pairAudioEl = null;
    }
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
    state.playingAi = null;
  }

  async function playAiVoice(lang, text, rate = 1.0) {
    stopAllAudio();
    if (!text) return;
    state.playingAi = lang;
    render();

    const apiLang = lang === "th" ? "th" : "my";
    const url = `/api/tts?lang=${apiLang}&text=${encodeURIComponent(text)}`;

    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error("TTS API error");
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      aiAudioEl = new Audio(objUrl);
      aiAudioEl.playbackRate = rate;
      aiAudioEl.onended = () => {
        URL.revokeObjectURL(objUrl);
        state.playingAi = null;
        render();
      };
      aiAudioEl.onerror = () => {
        URL.revokeObjectURL(objUrl);
        fallbackBrowserTTS(lang, text, rate);
      };
      await aiAudioEl.play();
    } catch {
      fallbackBrowserTTS(lang, text, rate);
    }
  }

  function fallbackBrowserTTS(lang, text, rate) {
    if (!("speechSynthesis" in window)) {
      state.playingAi = null;
      render();
      showToast("ไม่สามารถเล่นเสียง AI ได้ กรุณาเชื่อมต่ออินเทอร์เน็ต");
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === "th" ? "th-TH" : "my-MM";
    u.rate = rate;
    u.onend = () => { state.playingAi = null; render(); };
    u.onerror = () => { state.playingAi = null; render(); };
    window.speechSynthesis.speak(u);
  }

  function playPairSequential(cardId) {
    stopAllAudio();
    const recTh = getRec(cardId, "th");
    const recMm = getRec(cardId, "mm");
    const queue = [];
    if (recTh && recTh.audio_data) queue.push({ label: "ไทย", src: recTh.audio_data });
    if (recMm && recMm.audio_data) queue.push({ label: "พม่า", src: recMm.audio_data });
    if (queue.length === 0) {
      showToast("ยังไม่มีเสียงที่บันทึกไว้สำหรับการ์ดนี้");
      return;
    }

    let idx = 0;
    const playNext = () => {
      if (idx >= queue.length) {
        pairAudioEl = null;
        return;
      }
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
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
      "audio/ogg;codecs=opus",
      "audio/ogg",
    ];
    for (const m of candidates) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) {
        return m;
      }
    }
    return "";
  }

  async function toggleRecord(lang) {
    if (state.recordingLang === lang) {
      stopRecording();
      return;
    }
    if (state.recordingLang && state.recordingLang !== lang) {
      stopRecording();
    }

    stopAllAudio();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast("⚠️ เบราว์เซอร์นี้ไม่รองรับการอัดเสียง (กรุณาเปิดผ่าน Chrome หรือ Safari)");
      return;
    }

    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickMimeType();
      const opts = mimeType ? { mimeType, audioBitsPerSecond: 32000 } : {};
      mediaRecorder = new MediaRecorder(mediaStream, opts);
      recordedChunks = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) recordedChunks.push(e.data);
      };

      mediaRecorder.onstop = () => {
        const finalMime = mediaRecorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(recordedChunks, { type: finalMime });
        const durSec = Math.max(0.5, (Date.now() - recordStartTs) / 1000);
        const reader = new FileReader();
        reader.onloadend = () => {
          state.drafts[lang] = {
            dataUrl: reader.result,
            mimeType: finalMime,
            durationSec: Number(durSec.toFixed(1)),
          };
          state.recordingLang = null;
          state.recordingSec = 0;
          cleanupStream();
          render();
          showToast("✅ อัดเสียงเสร็จแล้ว! ลองกดฟังแล้วกดปุ่มบันทึกได้เลย");
        };
        reader.readAsDataURL(blob);
      };

      recordStartTs = Date.now();
      state.recordingLang = lang;
      state.recordingSec = 0;
      mediaRecorder.start(200);
      render();

      clearInterval(recordTimer);
      recordTimer = setInterval(() => {
        state.recordingSec = Number(((Date.now() - recordStartTs) / 1000).toFixed(1));
        const el = document.getElementById(`rec-timer-${lang}`);
        if (el) el.textContent = `${state.recordingSec.toFixed(1)} วิ`;
        if (state.recordingSec >= 45) {
          stopRecording();
        }
      }, 150);
    } catch (err) {
      cleanupStream();
      state.recordingLang = null;
      render();
      showToast("⚠️ ไม่สามารถเข้าถึงไมโครโฟน กรุณากดอนุญาต (Allow) ก่อนอัดเสียง");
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
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
      mediaStream = null;
    }
  }

  async function saveDraft(lang) {
    const card = getSelectedCard();
    const draft = state.drafts[lang];
    if (!card || !draft) return;

    const speakerName =
      lang === "th"
        ? (state.speakerTh || "").trim() || "ผู้อ่านไทย"
        : (state.speakerMm || "").trim() || "ผู้อ่านพม่า";

    if (lang === "th") localStorage.setItem(SPEAKER_KEY_TH, speakerName);
    else localStorage.setItem(SPEAKER_KEY_MM, speakerName);

    state.savingLang = lang;
    render();

    const res = await window.VoiceStudioDB.saveRecording({
      card_id: card.id,
      lang,
      speaker_name: speakerName,
      mime_type: draft.mimeType,
      audio_data: draft.dataUrl,
      duration_sec: draft.durationSec,
    });

    state.savingLang = null;
    if (!res.ok) {
      render();
      showToast(`❌ บันทึกไม่สำเร็จ: ${res.error || "ลองใหม่อีกครั้ง"}`);
      return;
    }

    state.mode = res.mode;
    state.recordings[`${card.id}__${lang}`] = res.row;
    state.drafts[lang] = null;
    render();
    showToast(
      res.mode === "cloud"
        ? `☁️ บันทึกเสียง${lang === "th" ? "ไทย" : "พม่า"}ขึ้น Cloud เรียบร้อย! (ครั้งที่ ${res.row.take_count || 1})`
        : `💾 บันทึกเสียง${lang === "th" ? "ไทย" : "พม่า"}ลงเครื่องเรียบร้อย!`
    );
  }

  async function deleteSaved(cardId, lang) {
    if (!confirm(`ต้องการลบเสียง${lang === "th" ? "ภาษาไทย" : "ภาษาพม่า"}ที่บันทึกไว้ของการ์ดนี้ใช่ไหมครับ?`)) return;
    await window.VoiceStudioDB.deleteRecording(cardId, lang);
    delete state.recordings[`${cardId}__${lang}`];
    render();
    showToast("🗑️ ลบเสียงบันทึกเรียบร้อยแล้ว");
  }

  function downloadAudio(cardId, lang) {
    const rec = getRec(cardId, lang);
    const card = state.cards.find((c) => c.id === cardId);
    if (!rec || !rec.audio_data) return;
    const ext = (rec.mime_type || "").includes("mp4") ? "m4a" : (rec.mime_type || "").includes("ogg") ? "ogg" : "webm";
    const safeName = `${cardId}-${lang}-${(card?.th || "blessing").slice(0, 18).replace(/[^\u0E00-\u0E7Fa-zA-Z0-9]+/g, "_")}.${ext}`;
    const a = document.createElement("a");
    a.href = rec.audio_data;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast("⬇️ กำลังดาวน์โหลดไฟล์เสียง...");
  }

  // ==================== Render ====================
  function renderRecorderBox(card, lang) {
    const isTh = lang === "th";
    const isRec = state.recordingLang === lang;
    const isSaving = state.savingLang === lang;
    const draft = state.drafts[lang];
    const saved = getRec(card.id, lang);
    const speakerVal = isTh ? state.speakerTh : state.speakerMm;

    return `
      <div class="rec-box ${isTh ? "thai-box" : "mm-box"}">
        <div class="rec-title">
          <h3>${isTh ? "🇹🇭 บันทึกเสียงภาษาไทย" : "🇲🇲 บันทึกเสียงพม่า (မြန်မာအသံသွင်းရန်)"}</h3>
          <span class="pill ${saved ? "done" : ""}">${saved ? `✓ อัดแล้ว (ครั้งที่ ${saved.take_count || 1})` : "ยังไม่อัด"}</span>
        </div>

        <input
          type="text"
          class="name-input"
          placeholder="${isTh ? "ชื่อผู้อ่านภาษาไทย (เช่น พี่ไพบูลย์)" : "ชื่อผู้อ่านพม่า / အမည် (เช่น ตินติน)"}"
          value="${esc(speakerVal)}"
          data-speaker="${lang}"
        />

        <button
          type="button"
          class="btn rec-btn-big ${isRec ? "recording" : isTh ? "btn-blue" : "btn-teal"}"
          data-action="toggle-rec"
          data-lang="${lang}"
        >
          ${
            isRec
              ? `⏹️ หยุดอัด (<span id="rec-timer-${lang}">${state.recordingSec.toFixed(1)} วิ</span>)`
              : saved
              ? isTh
                ? "🎙️ กดอัดเสียงไทยใหม่ (เซฟทับได้)"
                : "🎙️ อัดเสียงพม่าใหม่ (အသံအသစ်သွင်းမည်)"
              : isTh
              ? "🎙️ กดเริ่มอัดเสียงภาษาไทย"
              : "🎙️ กดเริ่มอัดเสียงพม่า (အသံသွင်းမည်)"
          }
        </button>

        ${
          draft
            ? `
              <div class="draft-box">
                <div style="font-size:0.82rem; font-weight:800; color:#92400e;">
                  🎧 เสียงที่เพิ่งอัด (${draft.durationSec} วินาที) — ลองฟังก่อนกดบันทึกครับ
                </div>
                <audio controls src="${draft.dataUrl}"></audio>
                <div class="action-row">
                  <button type="button" class="btn btn-green" style="flex:1;" data-action="save-draft" data-lang="${lang}" ${isSaving ? "disabled" : ""}>
                    ${isSaving ? "⏳ กำลังบันทึก..." : saved ? "💾 บันทึกเซฟทับของเดิม" : "💾 บันทึกเสียงนี้"}
                  </button>
                  <button type="button" class="btn btn-ghost btn-sm" data-action="clear-draft" data-lang="${lang}">
                    ✖ ยกเลิก
                  </button>
                </div>
              </div>
            `
            : ""
        }

        ${
          saved
            ? `
              <div class="saved-box">
                <div class="saved-meta">
                  <span>👤 ${esc(saved.speaker_name)} • ${Number(saved.duration_sec || 0).toFixed(1)} วิ</span>
                  <span>🕒 ${esc(formatDateTime(saved.updated_at))}</span>
                </div>
                <audio controls src="${saved.audio_data}"></audio>
                <div class="action-row">
                  <button type="button" class="btn btn-ghost btn-sm" data-action="download-audio" data-card="${esc(card.id)}" data-lang="${lang}">
                    ⬇️ โหลดไฟล์เสียง
                  </button>
                  <button type="button" class="btn btn-danger btn-sm" data-action="delete-saved" data-card="${esc(card.id)}" data-lang="${lang}">
                    🗑️ ลบ
                  </button>
                </div>
              </div>
            `
            : `<div style="font-size:0.8rem; color:#64748b; text-align:center; padding:6px 0;">ยังไม่มีเสียง${isTh ? "ภาษาไทย" : "ภาษาพม่า"}ที่บันทึกไว้สำหรับการ์ดนี้</div>`
        }
      </div>
    `;
  }

  function renderStudio() {
    const card = getSelectedCard();
    const cardIdx = state.cards.findIndex((c) => c.id === card.id);
    const hasTh = Boolean(getRec(card.id, "th"));
    const hasMm = Boolean(getRec(card.id, "mm"));

    return `
      <div class="section-head">
        <h2>1. เลือกแผ่นการ์ดคำอวยพร (${state.cards.length} แผ่น)</h2>
        <button type="button" class="btn btn-sm btn-pink" data-action="open-add-modal">➕ เพิ่มการ์ดใหม่</button>
      </div>

      <div class="card-strip">
        ${state.cards
          .map((c, idx) => {
            const cTh = Boolean(getRec(c.id, "th"));
            const cMm = Boolean(getRec(c.id, "mm"));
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

      <div class="blessing-stage">
        <div class="lights-bar">🔴 🟡 🟢 🔵 🟡 🔴 🟢 🟡 🔴</div>
        <div class="blessing-paper">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
            <span class="mini-num">การ์ดที่ ${cardIdx + 1} / ${state.cards.length}</span>
            <div style="display:flex; gap:6px;">
              <button type="button" class="btn btn-ghost btn-sm" data-action="prev-card">◀ ก่อนหน้า</button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="next-card">ถัดไป ▶</button>
            </div>
          </div>

          <div class="card-emoji">${esc(card.icon || "🎁")}</div>
          <div class="card-thai">${esc(card.th)}</div>
          <div class="card-mm mm">${esc(card.mm)}</div>

          ${
            card.pron_th || card.pron_mm || card.note
              ? `
                <div class="pron-box">
                  ${card.pron_th ? `<div class="pron-th">🗣️ คำอ่านพม่า (สำหรับคนไทย): ${esc(card.pron_th)}</div>` : ""}
                  ${card.pron_mm ? `<div class="pron-mm mm">🇲🇲 คำอ่านไทย (สำหรับคนพม่า): ${esc(card.pron_mm)}</div>` : ""}
                  ${card.note ? `<div class="card-note">💡 ${esc(card.note)}</div>` : ""}
                </div>
              `
              : ""
          }

          <div style="font-size:0.82rem; font-weight:800; color:#475569; margin-bottom:6px;">
            2. กดฟังเสียงต้นแบบจาก AI (ไทย / พม่า)
          </div>
          <div class="ai-bar">
            <button type="button" class="btn btn-blue" data-action="play-ai" data-lang="th" data-rate="1">
              ${state.playingAi === "th" ? "🔊 กำลังอ่านไทย..." : "🔊 ฟัง AI ภาษาไทย"}
            </button>
            <button type="button" class="btn btn-teal" data-action="play-ai" data-lang="mm" data-rate="1">
              ${state.playingAi === "mm" ? "🔊 กำลังอ่านพม่า..." : "🔊 ฟัง AI ภาษาพม่า"}
            </button>
            <button type="button" class="btn btn-gold btn-sm" data-action="play-ai" data-lang="mm" data-rate="0.78">
              🐢 พม่าช้าๆ
            </button>
            ${
              hasTh || hasMm
                ? `<button type="button" class="btn btn-dark btn-sm" data-action="play-pair" data-card="${esc(card.id)}">▶️ ฟังเสียงจริงคู่กัน (ไทย→พม่า)</button>`
                : ""
            }
          </div>
        </div>
      </div>

      <div class="section-head">
        <h2>3. อัดเสียงด้วยตัวเอง แล้วกดบันทึก (เซฟทับได้ตลอด)</h2>
      </div>
      <div class="recorder-grid">
        ${renderRecorderBox(card, "th")}
        ${renderRecorderBox(card, "mm")}
      </div>
    `;
  }

  function renderHistory() {
    const filtered = state.cards.filter((c) => {
      const hasTh = Boolean(getRec(c.id, "th"));
      const hasMm = Boolean(getRec(c.id, "mm"));
      if (state.historyFilter === "recorded") return hasTh || hasMm;
      if (state.historyFilter === "missing") return !hasTh || !hasMm;
      return true;
    });

    return `
      <div class="section-head">
        <h2>📜 ประวัติเสียงบันทึกทั้งหมด (${filtered.length} การ์ด)</h2>
        <div class="action-row">
          <button type="button" class="btn btn-sm ${state.historyFilter === "all" ? "btn-dark" : "btn-ghost"}" data-action="set-filter" data-filter="all">ทั้งหมด</button>
          <button type="button" class="btn btn-sm ${state.historyFilter === "recorded" ? "btn-green" : "btn-ghost"}" data-action="set-filter" data-filter="recorded">อัดแล้ว</button>
          <button type="button" class="btn btn-sm ${state.historyFilter === "missing" ? "btn-gold" : "btn-ghost"}" data-action="set-filter" data-filter="missing">ยังไม่ครบ 2 ภาษา</button>
          <button type="button" class="btn btn-sm btn-blue" data-action="refresh-cloud">🔄 รีเฟรชข้อมูล</button>
        </div>
      </div>

      <div class="history-list">
        ${
          filtered.length === 0
            ? `<div class="history-item" style="text-align:center; color:#64748b;">ไม่พบรายการในหมวดนี้</div>`
            : filtered
                .map((c, idx) => {
                  const recTh = getRec(c.id, "th");
                  const recMm = getRec(c.id, "mm");
                  return `
                    <div class="history-item">
                      <div class="history-head">
                        <div>
                          <div style="font-size:0.98rem; font-weight:800; color:#1d4ed8;">${esc(c.icon || "🎁")} ${idx + 1}. ${esc(c.th)}</div>
                          <div class="mm" style="font-size:0.95rem; font-weight:700; color:#0f172a; margin-top:2px;">${esc(c.mm)}</div>
                        </div>
                        <div class="action-row">
                          ${
                            recTh || recMm
                              ? `<button type="button" class="btn btn-dark btn-sm" data-action="play-pair" data-card="${esc(c.id)}">▶️ เล่นคู่ (ไทย→พม่า)</button>`
                              : ""
                          }
                          <button type="button" class="btn btn-pink btn-sm" data-action="jump-record" data-id="${esc(c.id)}">
                            🎙️ อัดใหม่ / เซฟทับ
                          </button>
                        </div>
                      </div>

                      <div class="history-tracks">
                        <div class="track-card ${recTh ? "has-audio" : ""}">
                          <div style="display:flex; justify-content:space-between; font-size:0.8rem; font-weight:700;">
                            <span>🇹🇭 เสียงไทย</span>
                            <span>${recTh ? `👤 ${esc(recTh.speaker_name)} • ${esc(formatDateTime(recTh.updated_at))}` : "ยังไม่ได้อัด"}</span>
                          </div>
                          ${
                            recTh
                              ? `
                                <audio controls src="${recTh.audio_data}"></audio>
                                <div class="action-row">
                                  <button type="button" class="btn btn-ghost btn-sm" data-action="download-audio" data-card="${esc(c.id)}" data-lang="th">⬇️ โหลด</button>
                                  <button type="button" class="btn btn-blue btn-sm" data-action="jump-record" data-id="${esc(c.id)}">🎙️ อัดไทยทับใหม่</button>
                                </div>
                              `
                              : `<button type="button" class="btn btn-blue btn-sm" data-action="jump-record" data-id="${esc(c.id)}">🎙️ ไปอัดเสียงไทย</button>`
                          }
                        </div>

                        <div class="track-card ${recMm ? "has-audio" : ""}">
                          <div style="display:flex; justify-content:space-between; font-size:0.8rem; font-weight:700;">
                            <span>🇲🇲 เสียงพม่า</span>
                            <span>${recMm ? `👤 ${esc(recMm.speaker_name)} • ${esc(formatDateTime(recMm.updated_at))}` : "ยังไม่ได้อัด"}</span>
                          </div>
                          ${
                            recMm
                              ? `
                                <audio controls src="${recMm.audio_data}"></audio>
                                <div class="action-row">
                                  <button type="button" class="btn btn-ghost btn-sm" data-action="download-audio" data-card="${esc(c.id)}" data-lang="mm">⬇️ โหลด</button>
                                  <button type="button" class="btn btn-teal btn-sm" data-action="jump-record" data-id="${esc(c.id)}">🎙️ อัดพม่าทับใหม่</button>
                                </div>
                              `
                              : `<button type="button" class="btn btn-teal btn-sm" data-action="jump-record" data-id="${esc(c.id)}">🎙️ ไปอัดเสียงพม่า</button>`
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
  }

  function renderAddModal() {
    if (!state.showAddModal) return "";
    return `
      <div class="modal-backdrop" data-action="close-modal-bg">
        <div class="modal-box">
          <h3 style="margin:0 0 12px; font-size:1.1rem; font-weight:800;">➕ เพิ่มการ์ดคำอวยพรใหม่</h3>
          <form id="addCardForm">
            <div class="form-field">
              <label>ไอคอน (Emoji)</label>
              <input type="text" name="icon" value="🎁" maxlength="6" />
            </div>
            <div class="form-field">
              <label>ข้อความภาษาไทย *</label>
              <textarea name="th" rows="2" required placeholder="เช่น ขอให้โชคดีตลอดปี"></textarea>
            </div>
            <div class="form-field">
              <label>ข้อความภาษาพม่า *</label>
              <textarea name="mm" class="mm" rows="2" required placeholder="เช่น တစ်နှစ်ပတ်လုံး ကံကောင်းပါစေ။"></textarea>
            </div>
            <div class="form-field">
              <label>คำอ่านพม่าเป็นภาษาไทย (ไม่บังคับ)</label>
              <input type="text" name="pron_th" placeholder="เช่น ตะ-นิด-ปัด-โล๊ง กั่น-ก๊าว-ป่า-เส่" />
            </div>
            <div class="form-field">
              <label>คำอ่านไทยเป็นภาษาพม่า (ไม่บังคับ)</label>
              <input type="text" name="pron_mm" class="mm" placeholder="สำหรับเพื่อนพม่าฝึกอ่านภาษาไทย" />
            </div>
            <div class="action-row" style="margin-top:12px;">
              <button type="submit" class="btn btn-green" style="flex:1;">💾 เพิ่มการ์ดนี้</button>
              <button type="button" class="btn btn-ghost" data-action="close-add-modal">ยกเลิก</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  function render() {
    const thCount = state.cards.filter((c) => Boolean(getRec(c.id, "th"))).length;
    const mmCount = state.cards.filter((c) => Boolean(getRec(c.id, "mm"))).length;
    const bothCount = state.cards.filter((c) => Boolean(getRec(c.id, "th")) && Boolean(getRec(c.id, "mm"))).length;

    const app = document.getElementById("app");
    app.innerHTML = `
      <div class="wrap">
        <header class="top-header">
          <div class="top-row">
            <div>
              <h1>🎙️ สตูดิโออัดเสียงการ์ดคำอวยพร ไทย–พม่า</h1>
              <div class="sub">ฟังเสียง AI • อัดเสียงจริงทั้งคนไทยและคนพม่า • บันทึกประวัติและอัดเซฟทับได้ตลอด</div>
            </div>
            <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
              <div class="sync-badge ${state.mode === "cloud" ? "cloud" : ""}">
                ${
                  state.mode === "cloud"
                    ? "☁️ Cloud Sync (แชร์ข้ามเครื่อง)"
                    : state.mode === "loading"
                    ? "⏳ กำลังโหลด..."
                    : "📱 บันทึกในเครื่องนี้ (Local)"
                }
              </div>
              <button type="button" class="sync-badge" style="cursor:pointer; color:#fff; font-family:inherit;" data-action="copy-link">
                ${state.linkCopied ? "✅ ก๊อปแล้ว" : "🔗 ก๊อปลิงก์แชร์"}
              </button>
            </div>
          </div>
          <div class="stats-strip">
            <span class="stat-chip">🃏 การ์ดทั้งหมด ${state.cards.length} แผ่น</span>
            <span class="stat-chip">🇹🇭 อัดไทยแล้ว ${thCount}/${state.cards.length}</span>
            <span class="stat-chip">🇲🇲 อัดพม่าแล้ว ${mmCount}/${state.cards.length}</span>
            <span class="stat-chip">⭐ ครบ 2 ภาษา ${bothCount}/${state.cards.length}</span>
          </div>
        </header>

        ${renderInAppBanner()}

        <nav class="tabs">
          <button type="button" class="tab-btn ${state.tab === "studio" ? "active" : ""}" data-action="set-tab" data-tab="studio">
            🎙️ ห้องอัดเสียงการ์ดคำอวยพร
          </button>
          <button type="button" class="tab-btn ${state.tab === "history" ? "active" : ""}" data-action="set-tab" data-tab="history">
            📜 ประวัติเสียงที่บันทึกไว้ (${thCount + mmCount} ไฟล์)
          </button>
        </nav>

        ${state.tab === "studio" ? renderStudio() : renderHistory()}
      </div>
      ${renderAddModal()}
    `;
  }

  // ==================== Event Delegation ====================
  document.addEventListener("input", (e) => {
    const inp = e.target.closest("input[data-speaker]");
    if (!inp) return;
    const lang = inp.getAttribute("data-speaker");
    if (lang === "th") {
      state.speakerTh = inp.value;
      localStorage.setItem(SPEAKER_KEY_TH, inp.value);
    } else {
      state.speakerMm = inp.value;
      localStorage.setItem(SPEAKER_KEY_MM, inp.value);
    }
  });

  document.addEventListener("submit", async (e) => {
    if (e.target && e.target.id === "addCardForm") {
      e.preventDefault();
      const fd = new FormData(e.target);
      const res = await window.VoiceStudioDB.addCustomCard({
        icon: fd.get("icon"),
        th: fd.get("th"),
        mm: fd.get("mm"),
        pron_th: fd.get("pron_th"),
        pron_mm: fd.get("pron_mm"),
      });
      if (res.ok && res.card) {
        state.cards.push(res.card);
        state.selectedCardId = res.card.id;
        state.showAddModal = false;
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

    if (action === "close-modal-bg" && e.target === btn) {
      state.showAddModal = false;
      render();
      return;
    }

    if (action === "set-tab") {
      state.tab = btn.getAttribute("data-tab") || "studio";
      render();
    } else if (action === "select-card") {
      stopAllAudio();
      state.selectedCardId = btn.getAttribute("data-id");
      state.drafts = { th: null, mm: null };
      render();
    } else if (action === "prev-card") {
      const i = state.cards.findIndex((c) => c.id === state.selectedCardId);
      const next = (i - 1 + state.cards.length) % state.cards.length;
      state.selectedCardId = state.cards[next].id;
      state.drafts = { th: null, mm: null };
      render();
    } else if (action === "next-card") {
      const i = state.cards.findIndex((c) => c.id === state.selectedCardId);
      const next = (i + 1) % state.cards.length;
      state.selectedCardId = state.cards[next].id;
      state.drafts = { th: null, mm: null };
      render();
    } else if (action === "play-ai") {
      const card = getSelectedCard();
      const lang = btn.getAttribute("data-lang");
      const rate = Number(btn.getAttribute("data-rate") || 1);
      playAiVoice(lang, lang === "th" ? card.th : card.mm, rate);
    } else if (action === "play-pair") {
      playPairSequential(btn.getAttribute("data-card"));
    } else if (action === "toggle-rec") {
      toggleRecord(btn.getAttribute("data-lang"));
    } else if (action === "save-draft") {
      saveDraft(btn.getAttribute("data-lang"));
    } else if (action === "clear-draft") {
      state.drafts[btn.getAttribute("data-lang")] = null;
      render();
    } else if (action === "delete-saved") {
      deleteSaved(btn.getAttribute("data-card"), btn.getAttribute("data-lang"));
    } else if (action === "download-audio") {
      downloadAudio(btn.getAttribute("data-card"), btn.getAttribute("data-lang"));
    } else if (action === "jump-record") {
      state.selectedCardId = btn.getAttribute("data-id");
      state.tab = "studio";
      state.drafts = { th: null, mm: null };
      render();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else if (action === "set-filter") {
      state.historyFilter = btn.getAttribute("data-filter") || "all";
      render();
    } else if (action === "refresh-cloud") {
      await hydrate();
      showToast("🔄 อัปเดตข้อมูลล่าสุดเรียบร้อย");
    } else if (action === "open-add-modal") {
      state.showAddModal = true;
      render();
    } else if (action === "close-add-modal") {
      state.showAddModal = false;
      render();
    } else if (action === "copy-link") {
      copyCurrentUrl();
    }
  });

  async function hydrate() {
    const { mode, recordingsMap, customCards } = await window.VoiceStudioDB.loadAll();
    state.mode = mode;
    state.recordings = recordingsMap || {};
    const defaults = [...(window.DEFAULT_BLESSING_CARDS || [])];
    const ids = new Set(defaults.map((c) => c.id));
    for (const cc of customCards || []) {
      if (!ids.has(cc.id)) defaults.push(cc);
    }
    state.cards = defaults;
    render();
  }

  render();
  hydrate();
})();
