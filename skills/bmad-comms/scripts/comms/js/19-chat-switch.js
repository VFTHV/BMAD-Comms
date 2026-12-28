// BC-083: under the hub (/c/<folder>/) the page lists every chat: a menu
// next to the title on desktop, a "Chats" list in the drawer on phone. The
// switcher stays hidden on a chat server's own page and on a file:// page.
const chatSwitch = $("chatSwitch");
const chatSwitchButton = $("chatSwitchButton");
const chatSwitchMenu = $("chatSwitchMenu");
const drawerChats = $("drawerChats");
const drawerChatList = $("drawerChatList");

const chatAgo = (iso) => {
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

const chatActivity = (chat) => {
  const counts = chat.agents || {};
  const parts = [];
  if (counts.online) parts.push(`${counts.online} online`);
  if (counts.working) parts.push(`${counts.working} working`);
  if (chat.stopped_at) return "stopped";
  if (!parts.length) parts.push(chat.server_up ? "no agents online" : "server off");
  return parts.join(", ");
};

const chatDotClass = (chat) => (chat.agents?.working ? "busy" : (chat.agents?.online ? "on" : ""));

if (HUB_BASE !== null) {
  const hubHref = (path) => `${HUB_BASE}/${path}`;
  let lastChatsHtml = "";
  const chatItemHtml = (chat) =>
    `<a class="chat-item" href="${esc(hubHref(chat.path))}"${chat.id === HUB_CHAT_ID ? ' aria-current="page"' : ""}>` +
    `<span class="dot ${chatDotClass(chat)}"></span>` +
    `<span class="chat-item-text"><span class="chat-item-title">${esc(chat.title)}</span>` +
    `<span class="chat-item-meta"><span>${esc(chatActivity(chat))}</span><span>${esc(chatAgo(chat.last_message_at))}</span></span></span></a>`;
  const renderChats = (chats) => {
    const html = chats.map(chatItemHtml).join("") +
      `<a class="chat-item chat-all" href="${esc(hubHref(""))}">All chats</a>`;
    if (html === lastChatsHtml) return;
    lastChatsHtml = html;
    chatSwitchMenu.innerHTML = html;
    drawerChatList.innerHTML = html;
  };
  const loadChats = async () => {
    try {
      const res = await fetch(hubHref("api/chats"), { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (!data || data.hub !== true || !Array.isArray(data.chats)) return;
      renderChats(data.chats);
      chatSwitch.hidden = false;
      drawerChats.hidden = false;
    } catch { /* no hub answered: keep the switcher hidden */ }
  };
  const setChatMenu = (open) => {
    chatSwitchMenu.hidden = !open;
    chatSwitchButton.setAttribute("aria-expanded", String(open));
    if (open) loadChats();
  };
  chatSwitchButton.addEventListener("click", () => setChatMenu(chatSwitchMenu.hidden));
  document.addEventListener("click", (ev) => {
    if (!chatSwitchMenu.hidden && !chatSwitch.contains(ev.target)) setChatMenu(false);
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !chatSwitchMenu.hidden) {
      setChatMenu(false);
      chatSwitchButton.focus();
    }
  });
  loadChats();
  setInterval(loadChats, 10_000);
}
