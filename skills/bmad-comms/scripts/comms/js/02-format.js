const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));

const fmtTime = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
};

const relTime = (iso) => {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "unknown";
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 5) return "now";
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
};

// Presence (BC-016): online only while the agent is actually subscribed
// (`bridge.py wait` running -> status "listening" + fresh heartbeat).
const isOnline = (agent) => {
  if (!agent || agent.status !== "listening") return false;
  const t = Date.parse(agent.last_seen || "");
  return !Number.isNaN(t) && Date.now() - t < 45_000;
};

// Working/busy: wait returned a message and the agent is processing it
// (not subscribed right now, so not "online").
const isBusy = (agent) => {
  if (!agent || agent.status !== "active") return false;
  const t = Date.parse(agent.last_seen || "");
  return !Number.isNaN(t) && Date.now() - t < 300_000;
};

const hashColorIndex = (role) => {
  let h = 0;
  for (const ch of String(role || "")) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0;
  return h % AGENT_PALETTE.length;
};

const agentColorVar = (role) => {
  const hex = agentColors[role] || AGENT_PALETTE[hashColorIndex(role)];
  const idx = AGENT_PALETTE.indexOf(hex);
  if (idx >= 0) return `var(--agent-c${idx})`;
  return /^#[0-9a-fA-F]{3,8}$/.test(String(hex || "")) ? hex : "var(--muted)";
};

const setConnection = (ok, label) => {
  connDot.classList.toggle("on", ok);
  connDot.classList.toggle("err", !ok);
  connLabel.textContent = label;
};

const parseRecipients = (to) => {
  if (Array.isArray(to)) return to.map((part) => String(part)).filter(Boolean);
  if (typeof to === "string") {
    return to.split(",").map((part) => part.trim()).filter(Boolean);
  }
  return [];
};

const formatRecipients = (to) => {
  const parts = parseRecipients(to);
  if (!parts.length) return "everyone";
  if (parts.some((part) => part === "all" || part === "both")) return "everyone";
  return parts.join(", ");
};

const linkify = (text) => {
  const raw = String(text ?? "");
  const re = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"']+)/g;
  let out = "";
  let last = 0;
  let match;
  while ((match = re.exec(raw)) !== null) {
    out += esc(raw.slice(last, match.index));
    if (match[1] !== undefined && match[2] !== undefined) {
      out += `<a href="${esc(match[2])}" target="_blank" rel="noopener noreferrer">${esc(match[1])}</a>`;
    } else {
      let url = match[3];
      let trailing = "";
      const punct = url.match(/[.,;:!?]+$/);
      if (punct) {
        trailing = punct[0];
        url = url.slice(0, -punct[0].length);
      }
      while (url.endsWith(")")) {
        const opens = (url.match(/\(/g) || []).length;
        const closes = (url.match(/\)/g) || []).length;
        if (opens >= closes) break;
        trailing = ")" + trailing;
        url = url.slice(0, -1);
      }
      out += `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>${esc(trailing)}`;
    }
    last = match.index + match[0].length;
  }
  out += esc(raw.slice(last));
  return out;
};

