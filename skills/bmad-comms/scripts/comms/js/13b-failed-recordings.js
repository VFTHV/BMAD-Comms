// #107: when transcription fails (network, server, API error, empty text) the
// recording is kept in this browser (IndexedDB) so it is not lost. Each kept
// recording gets Retry / Download / Discard, after the Whisper desktop app.
// Successful transcriptions never save audio. Nothing goes to the chat folder.
const failedBox = $("failedRecordings");
const MAX_FAILED_RECORDINGS = 5;
const failedDbName = `bmad-comms-failed-recordings${location.protocol === "file:" ? `-${DEFAULT_PORT}` : ""}${HUB_CHAT_ID ? `-${HUB_CHAT_ID}` : ""}`;
let failedRecordings = [];      // newest first: { id, blob, mime, createdAt, durationMs, size, reason }
let failedBusyId = "";
let failedArmedId = "";         // "Discard" asks for a second tap
let failedArmTimer = null;
let failedDbPromise = null;

const failedDb = () => {
  if (!failedDbPromise) {
    failedDbPromise = new Promise((resolve) => {
      try {
        const open = indexedDB.open(failedDbName, 1);
        open.onupgradeneeded = () => open.result.createObjectStore("recs", { keyPath: "id" });
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => resolve(null);
        open.onblocked = () => resolve(null);
      } catch { resolve(null); }
    });
  }
  return failedDbPromise;
};

const failedDbRun = async (mode, work) => {
  const db = await failedDb();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction("recs", mode);
      const store = tx.objectStore("recs");
      const req = work(store);
      tx.oncomplete = () => resolve(req ? req.result : true);
      tx.onerror = () => resolve(undefined);
      tx.onabort = () => resolve(undefined);
    } catch { resolve(undefined); }
  });
};

const fmtKept = (ms) => {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const audioExt = (mime) => {
  const m = String(mime || "").toLowerCase();
  if (m.includes("webm")) return "webm";
  if (m.includes("mp4") || m.includes("aac") || m.includes("m4a")) return "m4a";
  if (m.includes("ogg") || m.includes("opus")) return "ogg";
  if (m.includes("wav")) return "wav";
  if (m.includes("mpeg") || m.includes("mp3")) return "mp3";
  return "webm";
};

const renderFailedRecordings = () => {
  failedBox.hidden = !failedRecordings.length;
  failedBox.innerHTML = failedRecordings.map((r) => {
    const busy = r.id === failedBusyId;
    const armed = r.id === failedArmedId;
    const when = new Date(r.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    return `<div class="failed-rec${busy ? " busy" : ""}" data-id="${esc(r.id)}" role="alert">
      <div class="failed-body">
        <strong>${busy ? "Retrying…" : "Recording kept: not transcribed"}</strong>
        <span class="failed-detail">${esc(when)} · ${esc(fmtKept(r.durationMs))} · ${esc(fmtSize(r.size))} · ${esc(r.reason)}</span>
      </div>
      <div class="failed-actions">
        <button type="button" data-act="retry"${busy ? " disabled" : ""}>Retry</button>
        <button type="button" data-act="download"${busy ? " disabled" : ""}>Download</button>
        <button type="button" class="history-ghost${armed ? " armed" : ""}" data-act="discard"${busy ? " disabled" : ""}>${armed ? "Discard?" : "Discard"}</button>
      </div>
    </div>`;
  }).join("");
};

const dropFailedRecording = async (id) => {
  failedRecordings = failedRecordings.filter((r) => r.id !== id);
  if (failedArmedId === id) failedArmedId = "";
  renderFailedRecordings();
  await failedDbRun("readwrite", (store) => store.delete(id));
};

// Returns true when the audio is kept (so the error text can say where it is).
const keepFailedRecording = async (blob, durationMs, reason) => {
  const rec = {
    id: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    blob,
    mime: blob.type || "audio/webm",
    createdAt: Date.now(),
    durationMs,
    size: blob.size,
    reason,
  };
  failedRecordings = [rec, ...failedRecordings];
  const dropped = failedRecordings.slice(MAX_FAILED_RECORDINGS);
  failedRecordings = failedRecordings.slice(0, MAX_FAILED_RECORDINGS);
  renderFailedRecordings();
  // Memory keeps it even if IndexedDB is unavailable; the DB only adds reload safety.
  await failedDbRun("readwrite", (store) => {
    store.put(rec);
    dropped.forEach((old) => store.delete(old.id));
    return null;
  });
  return true;
};

const retryFailedRecording = async (id) => {
  const rec = failedRecordings.find((r) => r.id === id);
  if (!rec || failedBusyId) return;
  if (recordState !== "idle") {
    errorText.textContent = "Finish the current recording first, then retry.";
    return;
  }
  if (!whisperSettings.hasKey) {
    setSettingsOpen(true);
    errorText.textContent = "Enter an OpenAI API key in Recording settings before retrying.";
    return;
  }
  errorText.textContent = "";
  failedBusyId = id;
  recordState = "transcribing";
  setRecordUi();
  renderFailedRecordings();
  try {
    await deliverTranscript(await requestTranscript(rec.blob));
    failedBusyId = "";
    await dropFailedRecording(id);   // success: the audio is deleted
  } catch (err) {
    rec.reason = failureReason(err);
    errorText.textContent = `Retry failed: ${rec.reason}. The recording is still kept.`;
    await failedDbRun("readwrite", (store) => store.put(rec));
  } finally {
    failedBusyId = "";
    recordState = "idle";
    setRecordUi();
    renderFailedRecordings();
  }
};

const downloadFailedRecording = (id) => {
  const rec = failedRecordings.find((r) => r.id === id);
  if (!rec) return;
  const d = new Date(rec.createdAt);
  const pad = (n) => String(n).padStart(2, "0");
  const name = `recording-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.${audioExt(rec.mime)}`;
  const url = URL.createObjectURL(rec.blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
};

failedBox.addEventListener("click", (ev) => {
  const btn = ev.target.closest("button[data-act]");
  const row = ev.target.closest(".failed-rec");
  if (!btn || !row) return;
  const id = row.dataset.id;
  const act = btn.dataset.act;
  if (act === "retry") retryFailedRecording(id);
  else if (act === "download") downloadFailedRecording(id);
  else if (act === "discard") {
    if (failedArmedId === id) {
      clearTimeout(failedArmTimer);
      dropFailedRecording(id);
    } else {
      failedArmedId = id;
      clearTimeout(failedArmTimer);
      failedArmTimer = setTimeout(() => { failedArmedId = ""; renderFailedRecordings(); }, 3000);
      renderFailedRecordings();
    }
  }
});

(async () => {
  const saved = await failedDbRun("readonly", (store) => store.getAll());
  if (Array.isArray(saved) && saved.length) {
    const have = new Set(failedRecordings.map((r) => r.id));
    failedRecordings = [...failedRecordings, ...saved.filter((r) => r && r.blob && !have.has(r.id))]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, MAX_FAILED_RECORDINGS);
    renderFailedRecordings();
  }
})();
