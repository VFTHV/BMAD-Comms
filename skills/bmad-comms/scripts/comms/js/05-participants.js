const orderStorageKey = () =>
  `bmad-comms-order-${(window.__BMAD_SESSION || "default")}`;

const loadParticipantOrder = () => {
  try {
    const raw = localStorage.getItem(orderStorageKey());
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((role) => typeof role === "string") : [];
  } catch {
    return [];
  }
};

const saveParticipantOrder = (roles) => {
  try {
    localStorage.setItem(orderStorageKey(), JSON.stringify(roles));
  } catch {}
};

const sortAgents = (agents) => {
  const order = loadParticipantOrder();
  const rank = new Map(order.map((role, index) => [role, index]));
  return agents.slice().sort((a, b) => {
    const ai = rank.has(a.role) ? rank.get(a.role) : Number.POSITIVE_INFINITY;
    const bi = rank.has(b.role) ? rank.get(b.role) : Number.POSITIVE_INFINITY;
    if (ai !== bi) return ai - bi;
    return String(a.joined_at || "").localeCompare(String(b.joined_at || ""));
  });
};

// BC-069: model and context usage, filled in by the chat server.
const fmtTokens = (n) => {
  if (n >= 1_000_000) return `${Number((n / 1_000_000).toFixed(1))}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
};

const contextHtml = (ctx) => {
  if (!ctx || !ctx.total) return "";
  const pct = Math.max(0, Math.min(100, Number(ctx.percent) || 0));
  const level = pct >= 80 ? "high" : pct >= 50 ? "mid" : "low";
  const tokens = `${fmtTokens(ctx.used)} / ${fmtTokens(ctx.total)}`;
  const title = `${ctx.model}: ${ctx.used.toLocaleString()} of ${ctx.total.toLocaleString()} context tokens used`;
  return `<div class="ctx ${level}" title="${esc(title)}">
    <div class="ctx-line"><span class="ctx-model">${esc(ctx.model)}</span><span class="ctx-tokens">${esc(tokens)} tokens</span><span class="ctx-pct">${Math.round(pct)}%</span></div>
    <div class="ctx-bar" role="progressbar" aria-label="Context used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><span style="width:${pct}%"></span></div>
  </div>`;
};

const renderAgents = (state) => {
  if (state && state.session) window.__BMAD_SESSION = state.session;
  const agents = sortAgents(Object.values(state?.agents || {}));
  knownAgents = agents.map((a) => a.role);
  agentColors = {};
  agents.forEach((a) => {
    if (a && a.role && a.color) agentColors[a.role] = a.color;
  });
  const opts = ['<option value="all">all agents</option>']
    .concat(agents.map((a) => `<option value="${esc(a.role)}">${esc(a.name || a.role)} (${esc(a.role)})</option>`));
  const optionsHtml = opts.join("");
  // Do not rebuild the recipient options while the dropdown popover is open
  // (it would look like the page refreshed). Defer until it closes.
  if (optionsHtml !== lastToOptionsHtml) {
    if (toPopoverOpen) {
      pendingToOptions = { html: optionsHtml, roles: knownAgents };
    } else {
      applyToOptions(optionsHtml, knownAgents);
    }
  }

  // A saved participant filter can name someone who has since left: drop it,
  // or the chat would stay filtered on a card that no longer exists.
  if (agents.length) {
    const present = new Set(agents.map((a) => a.role));
    let dropped = false;
    Array.from(selectedParticipants).forEach((role) => {
      if (!present.has(role)) { selectedParticipants.delete(role); dropped = true; }
    });
    if (dropped) applyFilter();
  }

  if (!agents.length) {
    if (lastAgentsSig !== "empty") {
      agentsEl.innerHTML = '<div class="hint">No agents joined yet.</div>';
      lastAgentsSig = "empty";
      applyParticipantClasses();
    }
    return;
  }

  // Rebuild the participants sidebar only when its structure/content changes.
  // The "seen Xs ago" ticker changes every poll, so rewriting innerHTML for it
  // made the whole page look like it refreshes every second (and dropped text
  // selections). Update the ticker text in place instead.
  const sig = agents
    .map((a) => {
      const note = workingNote(a);
      return [a.role, a.name || "", a.status || "unknown", a.workspace || "", isOnline(a) ? "1" : "0", isBusy(a) ? "1" : "0", a.color || "",
        note ? `${note.source}:${note.what || ""}` : ""].join("\u001f");
    })
    .join("\u001e");
  if (sig !== lastAgentsSig) {
    agentsEl.innerHTML = agents.map((a) => {
      const note = workingNote(a);
      const online = isOnline(a) && !note;
      const busy = isBusy(a) || Boolean(note);
      const classes = ["agent", online ? "" : (busy ? "busy" : "offline"), a.status === "kicked" ? "kicked" : ""].filter(Boolean).join(" ");
      const dotClass = online ? "on" : (busy ? "busy" : "");
      const status = note ? "working" : (a.status || "unknown");
      const doing = note && note.what
        ? `<div class="working-note" title="${esc(note.what)}">${esc(note.what)}${note.since ? ` <span class="working-since">· ${esc(relTime(note.since).replace(" ago", ""))}</span>` : ""}</div>`
        : "";
      const ws = a.workspace ? `<div class="meta" title="${esc(a.workspace)}">${esc(a.workspace.split("/").slice(-2).join("/"))}</div>` : "";
      return `<div class="${classes}" style="--agent-color:${agentColorVar(a.role)}" data-role="${esc(a.role)}" data-status="${esc(a.status || "")}" draggable="true" role="button" tabindex="0" aria-pressed="false" title="Click to filter, drag to reorder, right-click to kick or clear">
        <div class="name"><span class="dot ${dotClass}"></span><span class="name-text">${esc(a.name || a.role)}</span><span class="seen-top"><span class="seen">seen ${esc(relTime(a.last_seen))}</span></span></div>
        <div class="role">${esc(a.role)} · ${esc(status)}${a.cli ? ` · ${esc(a.cli === "cursor" ? "Cursor" : "Claude")}` : ""}</div>
        ${doing}
        <div class="ctx-slot">${contextHtml(a.context)}</div>
        ${ws}
      </div>`;
    }).join("");
    lastAgentsSig = sig;
    agents.forEach((a, i) => {
      agentsEl.children[i].querySelector(".ctx-slot").dataset.sig = JSON.stringify(a.context || null);
    });
    applyParticipantClasses();
    return;
  }

  const cards = agentsEl.children;
  agents.forEach((a, i) => {
    const seenEl = cards[i] && cards[i].querySelector(".seen");
    if (!seenEl) return;
    const text = `seen ${relTime(a.last_seen)}`;
    if (seenEl.textContent !== text) seenEl.textContent = text;
    const sinceEl = cards[i].querySelector(".working-since");
    const note = workingNote(a);
    if (sinceEl && note && note.since) {
      const since = `· ${relTime(note.since).replace(" ago", "")}`;
      if (sinceEl.textContent !== since) sinceEl.textContent = since;
    }
    const slot = cards[i].querySelector(".ctx-slot");
    const ctxSig = JSON.stringify(a.context || null);
    if (slot && slot.dataset.sig !== ctxSig) {
      slot.innerHTML = contextHtml(a.context);
      slot.dataset.sig = ctxSig;
    }
  });
};

