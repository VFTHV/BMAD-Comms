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

// #112: the "Jump to latest" chip scrolls with a short ease-out animation, like
// most chat apps: 250 to 500 ms, longer for a longer distance. The user's own
// scrolling stops it, and "reduce motion" turns it off. Messages that arrive on
// their own (or that you send) still snap, so the list never lags behind them.
let scrollAnimation = 0;   // bumped to cancel a running animation
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const cancelScrollAnimation = () => { scrollAnimation += 1; };
const scrollDuration = (distance) => Math.min(500, Math.max(250, 200 + distance * 0.06));
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

// Scrolls the list to getTarget() (read every frame, so a message that arrives
// meanwhile moves the target). Resolves true when it got there, false if stopped.
const animateScroll = (getTarget) => {
  const run = (scrollAnimation += 1);
  const from = messagesEl.scrollTop;
  const distance = Math.abs(getTarget() - from);
  if (reducedMotion.matches || distance < 2) {
    messagesEl.scrollTop = getTarget();
    return Promise.resolve(true);
  }
  const duration = scrollDuration(distance);
  const startedAt = performance.now();
  return new Promise((resolve) => {
    const step = (now) => {
      if (run !== scrollAnimation) { resolve(false); return; }
      const t = Math.min(1, (now - startedAt) / duration);
      const target = getTarget();
      messagesEl.scrollTop = from + (target - from) * easeOutCubic(t);
      if (t < 1) {
        requestAnimationFrame(step);
      } else {
        messagesEl.scrollTop = getTarget();
        resolve(true);
      }
    };
    requestAnimationFrame(step);
  });
};
["wheel", "touchstart", "mousedown", "keydown"].forEach((name) => {
  messagesEl.addEventListener(name, cancelScrollAnimation, { passive: true });
});

const scrollToLatest = () => {
  cancelScrollAnimation();
  messagesEl.scrollTop = messagesEl.scrollHeight;
  unseenBelow = 0;
  updateJumpLatest();
};

const smoothScrollToLatest = async () => {
  const arrived = await animateScroll(() => messagesEl.scrollHeight - messagesEl.clientHeight);
  if (arrived) {
    unseenBelow = 0;
    updateJumpLatest();
  }
};

const appendEntries = (entries) => {
  if (!entries.length) return;
  const nearBottom = isNearBottom();
  // The first batch replays the whole history. A `clear` record in it must not
  // drop a participant filter that was restored from storage.
  const replaying = initialLoad;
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
    if (!replaying && e.details?.participant) selectedParticipants.delete(e.details.participant);
  });
  messagesEl.insertAdjacentHTML("beforeend", entries.map(messageHtml).join(""));
  loadSecrets(messagesEl);
  applyFilter();
  if (nearBottom || entries.some((e) => e.from === "user")) {
    scrollToLatest();
  } else {
    unseenBelow += entries.length;
    updateJumpLatest();
  }
  lastSeq = Math.max(lastSeq, ...entries.map((e) => Number(e.seq) || 0));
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

