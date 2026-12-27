// BC-058: long messages show their first MESSAGE_PREVIEW_CHARS characters
// (cut at a word break) with Show more / Show less. Find still searches the
// full text, which stays in the page.
const MESSAGE_PREVIEW_CHARS = 500;
const messageBodyHtml = (text) => {
  const full = String(text || "");
  if (full.length <= MESSAGE_PREVIEW_CHARS + 80) return `<div class="msg-body">${linkify(full)}</div>`;
  let cut = full.lastIndexOf(" ", MESSAGE_PREVIEW_CHARS);
  if (cut < MESSAGE_PREVIEW_CHARS * 0.6) cut = MESSAGE_PREVIEW_CHARS;
  const preview = full.slice(0, cut).replace(/[\s.,;:]+$/, "");
  return `<div class="msg-body collapsible collapsed">` +
    `<span class="msg-preview">${linkify(preview)}…</span>` +
    `<span class="msg-full">${linkify(full)}</span></div>` +
    `<button type="button" class="msg-more" aria-expanded="false">Show more</button>`;
};
messagesEl.addEventListener("click", (ev) => {
  const btn = ev.target.closest(".msg-more");
  if (!btn) return;
  const body = btn.previousElementSibling;
  const open = body.classList.toggle("collapsed") === false;
  btn.textContent = open ? "Show less" : "Show more";
  btn.setAttribute("aria-expanded", String(open));
});

const attachmentsHtml = (entry) => {
  const atts = Array.isArray(entry.attachments) ? entry.attachments : [];
  if (!atts.length) return "";
  const items = atts.map((att) => {
    if (!att || typeof att !== "object") return "";
    const url = att.url || (att.file ? `/attachments/${encodeURIComponent(att.file)}` : "");
    if (!url) return "";
    const name = att.name || att.file || "attachment";
    return `<a class="attachment att-open" href="${esc(url)}" data-full="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${esc(name)}">
      <img src="${esc(url)}" alt="${esc(name)}" loading="lazy">
      <span>${esc(name)}</span>
    </a>`;
  }).filter(Boolean);
  if (!items.length) return "";
  return `<div class="attachments">${items.join("")}</div>`;
};

const formatRecipientsHtml = (to) => {
  const parts = parseRecipients(to);
  if (!parts.length) return "everyone";
  if (parts.some((part) => part === "all" || part === "both")) return "everyone";
  return parts.map((part) => {
    if (part === "user") return "user";
    return `<span class="to-role" style="--agent-color:${agentColorVar(part)}">${esc(part)}</span>`;
  }).join(", ");
};

const messageHtml = (entry) => {
  const from = entry.from || "unknown";
  const isUser = from === "user";
  const isSystem = ["join", "leave", "idle", "clear"].includes(entry.status) || from === "system";
  const toParts = parseRecipients(entry.to);
  const attrs = `data-seq="${esc(entry.seq)}" data-from="${esc(from)}" data-to="${esc(JSON.stringify(toParts))}" data-ts="${esc(entry.timestamp || "")}"`;
  if (isSystem) {
    return `<div class="msg system" ${attrs}>
      <span>${esc(fmtTime(entry.timestamp))} · ${esc(entry.message)}</span>
    </div>`;
  }
  const toHtml = formatRecipientsHtml(entry.to);
  const senderColor = isUser ? "var(--accent)" : agentColorVar(from);
  const detailsStr = entry.details && Object.keys(entry.details).length
    ? `<details><summary>details</summary><pre>${linkify(JSON.stringify(entry.details, null, 2))}</pre></details>`
    : "";
  return `<div class="msg ${isUser ? "user" : "agent"}" ${attrs}>
    <div class="msg-head">
      <span class="sender chip" style="--agent-color:${senderColor}">${isUser ? "You" : esc(from)}</span>
      <span class="to">→ ${toHtml}</span>
      <span class="badge status-${esc(entry.status)}">${esc(entry.status || "message")}</span>
      <span class="time">#${esc(entry.seq)} · ${esc(fmtTime(entry.timestamp))}</span>
      <span class="receipt sent" title="Sent">✓</span>
    </div>
    ${messageBodyHtml(entry.message)}
    ${attachmentsHtml(entry)}
    ${detailsStr}
  </div>`;
};

const messageRecipientRoles = (from, toParts, state) => {
  const agents = Object.keys(state?.agents || {});
  const roles = [];
  const add = (role) => {
    if (!role || role === "user" || role === "system" || role === from) return;
    if (!roles.includes(role)) roles.push(role);
  };
  for (const part of toParts) {
    if (part === "all" || part === "both") {
      agents.forEach(add);
    } else if (part !== "user") {
      add(part);
    }
  }
  return roles;
};

const computeReceipt = (el, state) => {
  const from = el.dataset.from || "";
  let toParts = [];
  try {
    toParts = JSON.parse(el.dataset.to || "[]");
  } catch { toParts = []; }
  const seq = Number(el.dataset.seq) || 0;
  const ts = el.dataset.ts || "";
  const agents = state?.agents || {};
  const recipients = messageRecipientRoles(from, toParts, state);
  if (!recipients.length) {
    if (toParts.includes("user")) return { cls: "sent", glyph: "✓", title: "Sent to user" };
    return { cls: "sent", glyph: "✓", title: "Sent" };
  }
  const details = [];
  let seenCount = 0;
  let deliveredCount = 0;
  for (const role of recipients) {
    const agent = agents[role];
    if (!agent || typeof agent !== "object") {
      details.push(`${role}: not joined`);
      continue;
    }
    const joinedOk = !ts || !agent.joined_at || Date.parse(agent.joined_at) <= Date.parse(ts);
    if (!joinedOk) {
      details.push(`${role}: joined later`);
      continue;
    }
    const lastSeq = Number(agent.last_seq) || 0;
    if (seq > 0 && lastSeq >= seq) {
      seenCount += 1;
      details.push(`${role}: seen`);
    } else if (agent.status !== "offline" && agent.status !== "kicked") {
      deliveredCount += 1;
      details.push(`${role}: delivered`);
    } else {
      details.push(`${role}: ${agent.status === "kicked" ? "kicked" : "offline"}`);
    }
  }
  if (seenCount === recipients.length) {
    return { cls: "seen", glyph: "✓✓", title: `Seen by ${recipients.join(", ")}` };
  }
  if (seenCount > 0) {
    return { cls: "delivered", glyph: "✓", title: `Partially seen — ${details.join("; ")}` };
  }
  if (deliveredCount > 0) {
    return { cls: "delivered", glyph: "✓", title: `Delivered — ${details.join("; ")}` };
  }
  return { cls: "sent", glyph: "✓", title: `Sent — ${details.join("; ") || "waiting for recipients"}` };
};

const updateReceipts = (state) => {
  messagesEl.querySelectorAll(".msg[data-seq]").forEach((el) => {
    const receipt = el.querySelector(".receipt");
    if (!receipt) return;
    const info = computeReceipt(el, state);
    const cls = `receipt ${info.cls}`;
    if (receipt.className !== cls) receipt.className = cls;
    if (receipt.textContent !== info.glyph) receipt.textContent = info.glyph;
    if (receipt.title !== info.title) {
      receipt.title = info.title;
      receipt.setAttribute("aria-label", info.title);
    }
  });
};

