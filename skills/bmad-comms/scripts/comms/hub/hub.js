// BC-083: the hub page lists every chat and refreshes every 5 seconds.
const groupsEl = document.getElementById("chatGroups");
const summaryEl = document.getElementById("hubSummary");
const emptyEl = document.getElementById("hubEmpty");
const errorEl = document.getElementById("hubError");
let lastHtml = "";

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

const rowHtml = (chat) => {
  const dot = chat.agents?.working ? "busy" : (chat.agents?.online ? "on" : "");
  const when = ago(chat.last_message_at);
  const badges = [
    chat.server_up ? "" : '<span class="badge stopped">Server stopped</span>',
    chat.temporary ? '<span class="badge" title="In /tmp: gone after the Mac restarts">Temporary</span>' : "",
  ].join("");
  return `<li><a class="hub-chat" href="${esc(chat.path)}" data-id="${esc(chat.id)}">` +
    `<span class="dot ${dot}"></span>` +
    `<span class="hub-chat-body">` +
    `<span class="hub-chat-top"><span class="hub-chat-title">${esc(chat.title)}</span>` +
    (when ? `<time datetime="${esc(chat.last_message_at)}">${esc(when)}</time>` : "") + `</span>` +
    `<span class="hub-chat-path" title="${esc(chat.workspace || chat.bridge_dir)}">${esc(chat.workspace_display || chat.workspace || chat.bridge_dir)}</span>` +
    `<span class="hub-chat-meta"><span>${esc(activity(chat))}</span>${badges}</span>` +
    `</span></a></li>`;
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
  if (html === lastHtml) return;
  // Keep keyboard focus on the same chat across a refresh.
  const focusedId = document.activeElement?.closest?.(".hub-chat")?.dataset.id;
  groupsEl.innerHTML = html;
  lastHtml = html;
  if (focusedId) groupsEl.querySelector(`.hub-chat[data-id="${CSS.escape(focusedId)}"]`)?.focus();
};

const load = async () => {
  try {
    const res = await fetch("api/chats", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    render(Array.isArray(data?.chats) ? data.chats : []);
    errorEl.textContent = "";
  } catch (err) {
    errorEl.textContent = `The hub did not answer (${err.message}). It may have stopped: rerun setup_comms.py for any chat to start it.`;
  }
};

load();
setInterval(load, 5000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
