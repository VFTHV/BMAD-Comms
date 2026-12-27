let unseenBelow = 0;

const distanceFromBottom = () =>
  messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight;

const isNearBottom = () => distanceFromBottom() < 120;

const updateJumpLatest = () => {
  const farUp = distanceFromBottom() > Math.max(messagesEl.clientHeight, 480);
  jumpLatest.hidden = !farUp;
  jumpLatest.textContent = unseenBelow > 0
    ? `↓ ${unseenBelow} new message${unseenBelow === 1 ? "" : "s"}`
    : "↓ Jump to latest";
};

const scrollToLatest = () => {
  messagesEl.scrollTop = messagesEl.scrollHeight;
  unseenBelow = 0;
  updateJumpLatest();
};

const appendEntries = (entries) => {
  if (!entries.length) return;
  const nearBottom = isNearBottom();
  if (initialLoad) {
    messagesEl.innerHTML = "";
    initialLoad = false;
  }
  messagesEl.querySelectorAll(".filter-empty").forEach((node) => node.remove());
  // BC-048: a `clear` record lists the seqs it deleted from log.jsonl; drop
  // them from this page too (other open tabs get the same record).
  entries.filter((e) => e.status === "clear").forEach((e) => {
    const removed = Array.isArray(e.details?.removed_seqs) ? e.details.removed_seqs : [];
    removed.forEach((seq) => {
      messagesEl.querySelectorAll(`.msg[data-seq="${CSS.escape(String(seq))}"]`).forEach((node) => node.remove());
    });
    if (e.details?.participant) selectedParticipants.delete(e.details.participant);
  });
  messagesEl.insertAdjacentHTML("beforeend", entries.map(messageHtml).join(""));
  applyFilter();
  if (nearBottom || entries.some((e) => e.from === "user")) {
    scrollToLatest();
  } else {
    unseenBelow += entries.length;
    updateJumpLatest();
  }
  const latest = entries[entries.length - 1];
  lastSeq = Math.max(lastSeq, ...entries.map((e) => Number(e.seq) || 0));
  if (latest?.session) sessionPill.textContent = `session: ${latest.session}`;
};

async function getJson(path) {
  const res = await fetch(API_BASE + path, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function poll() {
  if (pollInFlight) return;
  pollInFlight = true;
  try {
    const [state, entries] = await Promise.all([
      getJson("/api/state"),
      getJson(`/api/log?since=${lastSeq}`),
    ]);
    setConnection(true, "live");
    if (state?.session) {
      const sessionText = `session: ${state.session}`;
      if (sessionPill.textContent !== sessionText) sessionPill.textContent = sessionText;
    }
    renderAgents(state);
    appendEntries(Array.isArray(entries) ? entries : []);
    updateReceipts(state);
    if (hadError) errorText.textContent = "";
    hadError = false;
  } catch (err) {
    if (!hadError) {
      setConnection(false, "disconnected");
      errorText.textContent = `Chat server unreachable (${err.message}). Start it with bridge.py serve.`;
      hadError = true;
    }
  } finally {
    pollInFlight = false;
  }
}

async function loadHealth() {
  try {
    const health = await getJson("/api/health");
    if (health?.bridge_dir) bridgePath.textContent = health.bridge_dir;
    if (health?.port && location.protocol === "file:") {
      // Allow a file:// page to find the rendered default port; if the server
      // port changed, tell the user the live URL.
      bridgePath.title = `http://127.0.0.1:${health.port}`;
    }
  } catch { /* poll() reports connectivity */ }
}

