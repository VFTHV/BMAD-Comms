// BC-051: the last 100 transcriptions, shown on the right of the recording
// settings panel (after whisper_desktop's HistoryList). Each one can be
// copied, inserted at the cursor, edited, or deleted. They are stored by the
// chat server in <BRIDGE_DIR>/.transcripts.json on this machine only.
const historyList = $("transcriptHistory");
const historyCount = $("transcriptHistoryCount");
const clearTranscriptsBtn = $("clearTranscriptsBtn");
let transcripts = [];
let editingTranscriptId = "";
let copiedTranscriptId = "";
let copiedTranscriptTimer = null;

const fmtTranscriptDate = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? String(iso || "")
    : d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};

const renderTranscripts = () => {
  historyCount.textContent = transcripts.length ? `(${transcripts.length})` : "";
  const tabCount = $("transcriptTabCount");
  if (tabCount) {
    tabCount.hidden = !transcripts.length;
    tabCount.textContent = String(transcripts.length);
  }
  clearTranscriptsBtn.disabled = !transcripts.length;
  if (!transcripts.length) {
    historyList.innerHTML = '<p class="hint">No transcriptions yet. Each recording you transcribe is saved here.</p>';
    return;
  }
  historyList.innerHTML = transcripts.map((t) => {
    const editing = t.id === editingTranscriptId;
    const copied = t.id === copiedTranscriptId;
    const body = editing
      ? `<textarea class="history-edit" aria-label="Edit transcription" title="Edit transcription (Cmd/Ctrl+Enter saves, Esc cancels)">${esc(t.text)}</textarea>`
      : `<div class="history-text">${esc(t.text)}</div>`;
    const actions = editing
      ? `<button type="button" data-act="save" title="Save (Cmd/Ctrl+Enter)">Save</button>
         <button type="button" class="history-ghost" data-act="cancel" title="Cancel (Esc)">Cancel</button>`
      : `<button type="button" data-act="copy" class="${copied ? "copied" : ""}">${copied ? "✓ Copied" : "Copy"}</button>
         <button type="button" data-act="insert" title="Insert at the cursor in the message box">Insert</button>
         <button type="button" class="history-ghost" data-act="edit">Edit</button>
         <button type="button" class="history-ghost" data-act="delete">Delete</button>`;
    return `<div class="history-item" data-id="${esc(t.id)}">
      <div class="history-meta">${esc(fmtTranscriptDate(t.timestamp))}${t.edited_at ? " · edited" : ""}</div>
      ${body}
      <div class="history-actions">${actions}</div>
    </div>`;
  }).join("");
  if (editingTranscriptId) {
    const box = historyList.querySelector(".history-edit");
    if (box) {
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    }
  }
};

const loadTranscripts = async () => {
  try {
    const data = await getJson("/api/transcripts");
    transcripts = Array.isArray(data) ? data : [];
    renderTranscripts();
  } catch { /* the panel keeps the last list */ }
};

const rememberTranscript = (entry) => {
  if (!entry || !entry.id) return;
  transcripts = [entry, ...transcripts.filter((t) => t.id !== entry.id)].slice(0, 100);
  renderTranscripts();
};

const changeTranscripts = async (body) => {
  const res = await fetch(API_BASE + "/api/transcripts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  transcripts = Array.isArray(data) ? data : [];
  renderTranscripts();
};

const saveTranscriptEdit = async (id) => {
  const box = historyList.querySelector(".history-edit");
  const text = (box?.value || "").trim();
  if (!text) {
    errorText.textContent = "A transcription can't be empty. Use Delete to remove it.";
    return;
  }
  try {
    editingTranscriptId = "";
    await changeTranscripts({ action: "update", id, text });
  } catch (err) {
    errorText.textContent = `Edit failed: ${err.message}`;
  }
};

historyList.addEventListener("click", async (ev) => {
  const btn = ev.target.closest("button[data-act]");
  const item = ev.target.closest(".history-item");
  if (!btn || !item) return;
  const id = item.dataset.id;
  const entry = transcripts.find((t) => t.id === id);
  if (!entry) return;
  const act = btn.dataset.act;
  if (act === "copy") {
    try {
      await navigator.clipboard.writeText(entry.text);
      copiedTranscriptId = id;
      clearTimeout(copiedTranscriptTimer);
      copiedTranscriptTimer = setTimeout(() => {
        copiedTranscriptId = "";
        renderTranscripts();
      }, 2000);
      renderTranscripts();
    } catch (err) {
      errorText.textContent = `Copy failed: ${err.message}`;
    }
  } else if (act === "insert") {
    insertAtCursor(entry.text);
  } else if (act === "edit") {
    editingTranscriptId = id;
    renderTranscripts();
  } else if (act === "cancel") {
    editingTranscriptId = "";
    renderTranscripts();
  } else if (act === "save") {
    await saveTranscriptEdit(id);
  } else if (act === "delete") {
    try {
      await changeTranscripts({ action: "delete", id });
    } catch (err) {
      errorText.textContent = `Delete failed: ${err.message}`;
    }
  }
});

historyList.addEventListener("keydown", (ev) => {
  if (!ev.target.classList.contains("history-edit")) return;
  if (ev.key === "Escape") {
    ev.preventDefault();
    ev.stopPropagation();
    editingTranscriptId = "";
    renderTranscripts();
  } else if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) {
    ev.preventDefault();
    saveTranscriptEdit(editingTranscriptId);
  }
});

clearTranscriptsBtn.addEventListener("click", async () => {
  if (!transcripts.length) return;
  if (!window.confirm(`Delete all ${transcripts.length} saved transcriptions?`)) return;
  try {
    editingTranscriptId = "";
    await changeTranscripts({ action: "clear" });
  } catch (err) {
    errorText.textContent = `Clear failed: ${err.message}`;
  }
});
