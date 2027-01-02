// BC-066: Copy and Read aloud under each message (message text only, not
// details). Read aloud uses the device's own voice (speechSynthesis, 06b-read-aloud.js), which
// works on the Mac and on the iPhone, over http too.
const svgIcon = (body) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICON_COPY = svgIcon('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>');
const ICON_CHECK = svgIcon('<path d="M5 12.5 10 17 19 7"/>');
const ICON_SPEAK = svgIcon('<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>');
const ICON_REPLY = svgIcon('<path d="M9 14 4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>');
const ICON_STOP = svgIcon('<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/>');
const ICON_PAUSE = svgIcon('<rect x="6.5" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1" fill="currentColor"/>');
const ICON_PLAY = svgIcon('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>');

// #105: values of the {{secret:name}} placeholders shown in the chat. Fetched
// when a message appears, kept only in memory, never written into the page text.
const secretCache = new Map();
const loadSecrets = async (root, force = false) => {
  const names = new Set();
  (root || messagesEl).querySelectorAll(".secret[data-secret]").forEach((el) => {
    if (force || !secretCache.has(el.dataset.secret)) names.add(el.dataset.secret);
  });
  if (!names.size) return;
  try {
    const res = await fetch(`${API_BASE}/api/secrets?names=${encodeURIComponent(Array.from(names).join(","))}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    Object.entries(data || {}).forEach(([name, value]) => {
      if (typeof value === "string") secretCache.set(name, value);
    });
  } catch { /* the stars stay; Copy then copies the placeholder name */ }
};

// reveal: Copy puts the real value in; everything else (Read aloud) says "hidden".
const messageText = (msgEl, reveal = false) => {
  const body = msgEl.querySelector(".msg-body");
  if (!body) return "";
  const full = body.querySelector(".msg-full");
  const clone = (full || body).cloneNode(true);
  clone.querySelectorAll(".secret[data-secret]").forEach((el) => {
    const name = el.dataset.secret;
    el.replaceWith(document.createTextNode(
      reveal ? (secretCache.has(name) ? secretCache.get(name) : `{{secret:${name}}}`) : "hidden"));
  });
  // Markdown blocks: keep line breaks in the copied / spoken text.
  clone.querySelectorAll("br").forEach((el) => el.replaceWith(document.createTextNode("\n")));
  clone.querySelectorAll("p, li, pre, blockquote, h3, h4, h5, h6, tr").forEach((el) => el.append(document.createTextNode("\n")));
  return clone.textContent.replace(/\n{3,}/g, "\n\n").trim();
};
const hasMissingSecret = (msgEl) =>
  Array.from(msgEl.querySelectorAll(".secret[data-secret]")).some((el) => !secretCache.has(el.dataset.secret));

const copyText = async (text) => {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  // http pages (the phone over plain Tailscale) have no clipboard API.
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.cssText = "position:fixed;top:-1000px;opacity:0";
  document.body.appendChild(area);
  area.select();
  area.setSelectionRange(0, text.length);
  const ok = document.execCommand("copy");
  area.remove();
  if (!ok) throw new Error("copy blocked");
};

// #127: while a message is read aloud its speak button becomes Pause / Play and
// a Stop button appears next to it; stopping (or the end) brings back the speaker.
let speakingButton = null;
let speakingStopButton = null;
let speechPaused = false;
const paintSpeakButton = () => {
  if (!speakingButton) return;
  speakingButton.innerHTML = speechPaused ? ICON_PLAY : ICON_PAUSE;
  speakingButton.setAttribute("aria-label", speechPaused ? "Resume reading" : "Pause reading");
  speakingButton.title = speechPaused ? "Resume" : "Pause";
};
const resetSpeakButton = () => {
  if (speakingStopButton) { speakingStopButton.remove(); speakingStopButton = null; }
  if (!speakingButton) return;
  speakingButton.innerHTML = ICON_SPEAK;
  speakingButton.classList.remove("active");
  speakingButton.setAttribute("aria-label", "Read message aloud");
  speakingButton.title = "Read aloud";
  if (speakingButton.parentElement) speakingButton.parentElement.classList.remove("speaking");
  speakingButton = null;
  speechPaused = false;
};

messagesEl.addEventListener("click", async (ev) => {
  const btn = ev.target.closest(".msg-action");
  if (!btn) return;
  const msgEl = btn.closest(".msg");
  if (btn.dataset.act === "reply") {
    if (msgEl) startReply(msgEl);
    return;
  }
  if (btn.dataset.act === "speak-stop") {
    stopReadAloud();
    return;
  }
  const isCopy = btn.dataset.act === "copy";
  // A secret saved after the message appeared is picked up here (slower path).
  if (isCopy && msgEl && hasMissingSecret(msgEl)) await loadSecrets(msgEl, true);
  const text = msgEl ? messageText(msgEl, isCopy) : "";
  if (!text) return;
  if (isCopy) {
    try {
      await copyText(text);
      btn.innerHTML = ICON_CHECK;
      btn.classList.add("done");
      btn.title = hasMissingSecret(msgEl) ? "Copied, but the secret is not saved yet" : "Copied";
    } catch {
      btn.title = "Copy failed";
    }
    setTimeout(() => {
      btn.innerHTML = ICON_COPY;
      btn.classList.remove("done");
      btn.title = "Copy";
    }, 1500);
    return;
  }
  if (!("speechSynthesis" in window) && typeof Audio === "undefined") {
    btn.title = "This browser cannot read aloud";
    return;
  }
  if (speakingButton === btn) {   // the same button again: pause or resume
    togglePauseReadAloud();
    return;
  }
  stopReadAloud();
  startReadAloud(btn, text);
});

// BC-058: long messages show their first MESSAGE_PREVIEW_CHARS characters
// (cut at a word break) with Show more / Show less. Find still searches the
// full text, which stays in the page.
const MESSAGE_PREVIEW_CHARS = 500;
// Message text is rendered as Markdown (02b-markdown.js): the full text in
// blocks; the preview is the same renderer over the cut raw text.
const messageBodyHtml = (text) => {
  const full = String(text || "");
  if (full.length <= MESSAGE_PREVIEW_CHARS + 80) return `<div class="msg-body md">${mdBlocks(full)}</div>`;
  let cut = full.lastIndexOf(" ", MESSAGE_PREVIEW_CHARS);
  if (cut < MESSAGE_PREVIEW_CHARS * 0.6) cut = MESSAGE_PREVIEW_CHARS;
  const preview = full.slice(0, cut).replace(/[\s.,;:]+$/, "");
  return `<div class="msg-body md collapsible collapsed">` +
    `<div class="msg-preview">${mdBlocks(preview, true)}…</div>` +
    `<div class="msg-full">${mdBlocks(full)}</div></div>` +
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
    const raw = att.url || (att.file ? `/attachments/${encodeURIComponent(att.file)}` : "");
    // BC-083: attachment paths are relative to the chat server, which may sit under the hub.
    const url = raw.startsWith("/attachments/") ? API_BASE + raw : raw;
    if (!url) return "";
    const name = att.name || att.file || "attachment";
    const mime = normalizeAttachmentMime(att.mime, name);
    if (isPreviewableImage(mime)) {
      return `<a class="attachment att-open attachment-img" href="${esc(url)}" data-full="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${esc(name)}">
        <img src="${esc(url)}" alt="${esc(name)}" loading="lazy">
        <span>${esc(name)}</span>
      </a>`;
    }
    const kind = attachmentKind(mime);
    const size = att.size ? ` · ${formatAttachmentSize(att.size)}` : "";
    return `<a class="attachment attachment-file attachment-${esc(kind)}" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${esc(name)}">
      <span class="attachment-badge">${esc(attachmentBadge(mime))}</span>
      <span class="attachment-name">${esc(name)}${esc(size)}</span>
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
  const isSystem = ["join", "leave", "idle", "clear", "rename"].includes(entry.status) || from === "system";
  const toParts = parseRecipients(entry.to);
  const attrs = `data-seq="${esc(entry.seq)}" data-from="${esc(from)}" data-to="${esc(JSON.stringify(toParts))}" data-ts="${esc(entry.timestamp || "")}"`;
  if (isSystem) {
    return `<div class="msg system" ${attrs}>
      <span>${messageTimeHtml(entry.timestamp)} · ${esc(entry.message)}</span>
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
      ${isUser && entry.via === "terminal" ? `<span class="via-terminal" title="Sent with --from user --owner from a command line, not typed on this page">via terminal</span>` : ""}
      <span class="to">→ ${toHtml}</span>
      <span class="badge status-${esc(entry.status)}">${esc(entry.status || "message")}</span>
      ${Number(entry.reply_to) > 0 ? `<button type="button" class="reply-ref" data-reply-ref="${esc(entry.reply_to)}" title="Go to message #${esc(entry.reply_to)}">↩ re #${esc(entry.reply_to)}</button>` : ""}
    </div>
    ${messageBodyHtml(entry.message)}
    ${attachmentsHtml(entry)}
    ${detailsStr}
    <div class="msg-foot">
      <div class="msg-actions">
        <button type="button" class="msg-action" data-act="copy" aria-label="Copy message" title="Copy">${ICON_COPY}</button>
        <button type="button" class="msg-action" data-act="speak" aria-label="Read message aloud" title="Read aloud">${ICON_SPEAK}</button>
      </div>
      <button type="button" class="msg-action msg-reply" data-act="reply" aria-label="Reply to message #${esc(entry.seq)}" title="Reply to #${esc(entry.seq)}">${ICON_REPLY}</button>
      <span class="time">#${esc(entry.seq)} · ${messageTimeHtml(entry.timestamp)}</span>
      <span class="receipt sent" title="Sent">✓</span>
    </div>
  </div>`;
};

// Only messages still showing a relative time carry data-recent.
const refreshMessageTimes = () => {
  const now = Date.now();
  messagesEl.querySelectorAll("time[data-recent]").forEach((el) => {
    const iso = el.dataset.recent;
    const recent = recentTime(iso, now);
    const label = recent || fmtTime(iso);
    if (el.textContent !== label) el.textContent = label;
    if (!recent) delete el.dataset.recent;
  });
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

