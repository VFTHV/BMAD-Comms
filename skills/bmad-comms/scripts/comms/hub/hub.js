// BC-083: the hub page lists every chat and refreshes every 5 seconds.
// BC-084: each chat has Stop (with a confirm step) or, once stopped, Start.
const groupsEl = document.getElementById("chatGroups");
const summaryEl = document.getElementById("hubSummary");
const emptyEl = document.getElementById("hubEmpty");
const errorEl = document.getElementById("hubError");
const announceEl = document.getElementById("hubAnnounce");
const announced = {};     // id -> last job text read out
let lastHtml = "";
let lastChats = [];
let confirming = "";      // id of the chat whose Stop is waiting for a confirm
const actionErrors = {};  // id -> message from a refused Stop or Start
const RECENT_JOB_MS = 2 * 60_000;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));

const ago = (iso) => {
  const t = Date.parse(iso || "");
  if (Number.isNaN(t)) return "";
  const minutes = Math.max(0, Math.floor((Date.now() - t) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
};

const isLive = (chat) => (chat.agents?.online || 0) + (chat.agents?.working || 0) > 0;

const activity = (chat) => {
  const counts = chat.agents || {};
  const parts = [];
  if (counts.online) parts.push(`${counts.online} online`);
  if (counts.working) parts.push(`${counts.working} working`);
  if (counts.offline) parts.push(`${counts.offline} offline`);
  return parts.length ? parts.join(", ") : "No agents";
};

const jobRunning = (chat) => chat.job?.state === "running";

const jobLine = (chat) => {
  const job = chat.job;
  if (actionErrors[chat.id]) return { text: actionErrors[chat.id], failed: true };
  if (!job) return null;
  if (job.state === "running") {
    return { text: job.kind === "stop"
      ? "Stopping: agents still here get up to 2 minutes to hand over…"
      : "Starting…" };
  }
  const finished = Date.parse(job.finished_at || "");
  if (Number.isNaN(finished) || Date.now() - finished > RECENT_JOB_MS) return null;
  const verb = job.kind === "stop" ? "Stop" : "Start";
  return job.state === "failed"
    ? { text: `${verb} failed: ${job.text || "no details"}`, failed: true }
    : { text: job.text || (job.kind === "stop" ? "Stopped." : "Started.") };
};

const actionsHtml = (chat) => {
  const id = esc(chat.id);
  const busy = jobRunning(chat) ? " disabled" : "";
  if (confirming === chat.id && !chat.stopped_at) {
    return `<div class="hub-confirm" role="group" aria-label="Stop ${esc(chat.title)}">` +
      `<p>Stop this chat? Agents still here get up to 2 minutes to hand over, then everyone is kicked ` +
      `and servers running in its folders stop. The history and files are kept.</p>` +
      `<div class="hub-confirm-buttons">` +
      `<button type="button" class="hub-btn danger" data-act="confirm-stop" data-id="${id}">Stop chat</button>` +
      `<button type="button" class="hub-btn" data-act="cancel" data-id="${id}">Cancel</button>` +
      `</div></div>`;
  }
  if (chat.stopped_at) {
    return `<div class="hub-actions"><button type="button" class="hub-btn" data-act="start" data-id="${id}"${busy}>Start</button></div>`;
  }
  if (chat.can_stop) {
    return `<div class="hub-actions"><button type="button" class="hub-btn quiet" data-act="stop" data-id="${id}"${busy}` +
      ` aria-label="Stop ${esc(chat.title)}">Stop</button></div>`;
  }
  return "";
};

const rowHtml = (chat) => {
  const dot = chat.agents?.working ? "busy" : (chat.agents?.online ? "on" : "");
  const when = ago(chat.last_message_at);
  const badges = [
    chat.stopped_at
      ? `<span class="badge stopped" title="Stopped by ${esc(chat.stopped_by)} ${esc(ago(chat.stopped_at))}">Stopped</span>`
      : (chat.server_up ? "" : '<span class="badge">Server off</span>'),
    chat.temporary ? '<span class="badge" title="In /tmp: gone after the Mac restarts">Temporary</span>' : "",
  ].join("");
  const job = jobLine(chat);
  return `<li class="hub-item${chat.stopped_at ? " is-stopped" : ""}">` +
    `<a class="hub-chat" href="${esc(chat.path)}" data-id="${esc(chat.id)}">` +
    `<span class="dot ${dot}"></span>` +
    `<span class="hub-chat-body">` +
    `<span class="hub-chat-top"><span class="hub-chat-title">${esc(chat.title)}</span>` +
    (when ? `<time datetime="${esc(chat.last_message_at)}">${esc(when)}</time>` : "") + `</span>` +
    `<span class="hub-chat-path" title="${esc(chat.workspace || chat.bridge_dir)}">${esc(chat.workspace_display || chat.workspace || chat.bridge_dir)}</span>` +
    `<span class="hub-chat-meta"><span>${esc(activity(chat))}</span>${badges}</span>` +
    `</span></a>` + actionsHtml(chat) +
    (job ? `<p class="hub-job${job.failed ? " failed" : ""}">${esc(job.text)}</p>` : "") +
    `</li>`;
};

const groupHtml = (title, chats, showTitle) => chats.length
  ? `<section class="hub-group">${showTitle ? `<h2>${esc(title)}</h2>` : ""}<ul class="hub-list">${chats.map(rowHtml).join("")}</ul></section>`
  : "";

const render = (chats) => {
  const live = chats.filter(isLive);
  const quiet = chats.filter((chat) => !isLive(chat));
  const both = live.length > 0 && quiet.length > 0;
  const html = groupHtml("Agents online", live, both) + groupHtml("No agents online", quiet, both);
  summaryEl.textContent = chats.length
    ? `${chats.length} chat${chats.length === 1 ? "" : "s"}, ${live.length} with agents online`
    : "No chats";
  emptyEl.hidden = chats.length > 0;
  lastChats = chats;
  for (const chat of chats) {
    const text = jobLine(chat)?.text || "";
    if (text && announced[chat.id] !== text) announceEl.textContent = `${chat.title}: ${text}`;
    announced[chat.id] = text;
  }
  if (html === lastHtml) { schedule(); return; }
  // Keep keyboard focus on the same link or button across a refresh.
  const active = document.activeElement;
  const focusedId = active?.dataset?.id;
  const focusedAct = active?.dataset?.act || "";
  groupsEl.innerHTML = html;
  lastHtml = html;
  if (focusedId) {
    const sel = focusedAct ? `[data-act="${focusedAct}"]` : ".hub-chat";
    const again = groupsEl.querySelector(`${sel}[data-id="${CSS.escape(focusedId)}"]`)
      || groupsEl.querySelector(`[data-id="${CSS.escape(focusedId)}"]`);
    again?.focus();
  }
  schedule();
};

const rerender = () => { lastHtml = ""; render(lastChats); };

const act = async (id, action, payload = {}) => {
  delete actionErrors[id];
  try {
    const res = await fetch(`api/chats/${encodeURIComponent(id)}/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok && res.status !== 409) {
      const data = await res.json().catch(() => ({}));
      actionErrors[id] = data.error || `The hub refused it (HTTP ${res.status}).`;
    } else if (res.status === 409) {
      const data = await res.json().catch(() => ({}));
      if (!data.job) actionErrors[id] = data.error || "The hub refused it.";
    }
  } catch (err) {
    actionErrors[id] = `The hub did not answer (${err.message}).`;
  }
  await load();
};

groupsEl.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-act]");
  if (!button) return;
  const { id, act: action } = button.dataset;
  if (action === "stop") {
    confirming = id;
    rerender();
    groupsEl.querySelector(`[data-act="cancel"][data-id="${CSS.escape(id)}"]`)?.focus();
  } else if (action === "cancel") {
    confirming = "";
    rerender();
    groupsEl.querySelector(`[data-act="stop"][data-id="${CSS.escape(id)}"]`)?.focus();
  } else if (action === "confirm-stop") {
    confirming = "";
    act(id, "stop");
  } else if (action === "start") {
    act(id, "start");
  }
});

groupsEl.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !confirming) return;
  const id = confirming;
  confirming = "";
  rerender();
  groupsEl.querySelector(`[data-act="stop"][data-id="${CSS.escape(id)}"]`)?.focus();
});

const load = async () => {
  try {
    const res = await fetch("api/chats", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    render(Array.isArray(data?.chats) ? data.chats : []);
    errorEl.textContent = "";
  } catch (err) {
    errorEl.textContent = `The hub did not answer (${err.message}). It may have stopped: rerun setup_comms.py for any chat to start it.`;
    schedule();
  }
};

// Refresh every 5 seconds, or every 1.5 while a Stop or Start is running.
let timer = 0;
function schedule() {
  clearTimeout(timer);
  timer = setTimeout(load, lastChats.some(jobRunning) ? 1500 : 5000);
}

load();
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
