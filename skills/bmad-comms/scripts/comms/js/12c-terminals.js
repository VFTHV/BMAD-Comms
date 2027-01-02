// Terminal tab for the desktop app: xterm.js views on agent terminals hosted
// by the desktop app's background terminal daemon (node-pty). Each terminal is
// a real PTY that survives closing and reopening the app. In a browser
// window.bmadDesktop is absent and none of this runs.
const terminalDesktop =
  window.bmadDesktop && window.bmadDesktop.terminals && window.bmadDesktop.terminalAssetsBase
    ? window.bmadDesktop
    : null;
const TERMINAL_THEME = {
  background: "#1e1e1e",
  foreground: "#cccccc",
  cursor: "#ffffff",
  cursorAccent: "#1e1e1e",
  selectionBackground: "#264f78",
  black: "#000000",
  red: "#cd3131",
  green: "#0dbc79",
  yellow: "#e5e510",
  blue: "#2472c8",
  magenta: "#bc3fbc",
  cyan: "#11a8cd",
  white: "#e5e5e5",
  brightBlack: "#666666",
  brightRed: "#f14c4c",
  brightGreen: "#23d18b",
  brightYellow: "#f5f543",
  brightBlue: "#3b8eea",
  brightMagenta: "#d670d6",
  brightCyan: "#29b8db",
  brightWhite: "#ffffff",
};
let terminalsState = [];
let activeTerminalId = "";
let creatingShellTerminal = false;
const terminalViews = new Map();
let xtermLoadPromise = null;

const loadXtermAssets = () => {
  if (window.Terminal && window.FitAddon && window.FitAddon.FitAddon) return Promise.resolve();
  if (xtermLoadPromise) return xtermLoadPromise;
  const base = terminalDesktop ? terminalDesktop.terminalAssetsBase : "";
  if (!base) return Promise.reject(new Error("terminal assets are not available"));
  xtermLoadPromise = new Promise((resolve, reject) => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = `${base}xterm.css`;
    document.head.appendChild(css);
    const script = document.createElement("script");
    script.src = `${base}xterm.js`;
    script.onload = () => {
      const fitScript = document.createElement("script");
      fitScript.src = `${base}addon-fit.js`;
      fitScript.onload = () => resolve();
      fitScript.onerror = () => reject(new Error("could not load addon-fit.js"));
      document.head.appendChild(fitScript);
    };
    script.onerror = () => reject(new Error("could not load xterm.js"));
    document.head.appendChild(script);
  }).catch((err) => {
    xtermLoadPromise = null;
    throw err;
  });
  return xtermLoadPromise;
};

const fitTerminal = (id) => {
  if (!id) return;
  const view = terminalViews.get(id);
  if (!view || !view.fit || !view.term) return;
  if (!view.pane.classList.contains("active")) return;
  try {
    view.fit.fit();
  } catch {
    // hidden or not laid out yet
  }
};

const renderTerminalTabBar = () => {
  const bar = $("terminalTabsBar");
  if (!bar) return;
  bar.innerHTML = "";
  terminalsState.forEach((info) => {
    const tab = document.createElement("div");
    tab.className =
      "terminal-tab" +
      (info.id === activeTerminalId ? " active" : "") +
      (info.exited ? " exited" : "");
    tab.dataset.id = info.id;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", info.id === activeTerminalId ? "true" : "false");
    tab.title = info.participant ? `${info.title} (${info.participant})` : info.title || "terminal";
    if (info.exited) tab.title += " — exited";
    const dot = document.createElement("span");
    dot.className = "term-status-dot";
    dot.setAttribute("aria-hidden", "true");
    tab.appendChild(dot);
    const label = document.createElement("button");
    label.type = "button";
    label.className = "term-label";
    label.textContent = info.title || info.participant || "terminal";
    label.addEventListener("click", () => selectTerminal(info.id));
    tab.appendChild(label);
    const close = document.createElement("button");
    close.type = "button";
    close.className = "term-close";
    close.title = "Close terminal";
    close.setAttribute("aria-label", `Close ${info.title || "terminal"}`);
    close.textContent = "×";
    close.addEventListener("click", (ev) => {
      ev.stopPropagation();
      closeTerminal(info.id);
    });
    tab.appendChild(close);
    bar.appendChild(tab);
  });
  const empty = $("terminalEmpty");
  if (empty) empty.hidden = terminalsState.length > 0;
  const count = $("terminalTabCount");
  if (count) {
    count.hidden = !terminalsState.length;
    count.textContent = String(terminalsState.length);
  }
};

const selectTerminal = (id, focus = true) => {
  if (!terminalViews.has(id) && !terminalsState.some((info) => info.id === id)) return;
  activeTerminalId = id;
  terminalViews.forEach((view, tid) => {
    view.pane.classList.toggle("active", tid === id);
  });
  renderTerminalTabBar();
  requestAnimationFrame(() => {
    fitTerminal(id);
    const view = terminalViews.get(id);
    if (focus && view && view.term && !view.exited) view.term.focus();
  });
};

const disposeTerminalView = (id) => {
  const view = terminalViews.get(id);
  if (!view) return;
  terminalViews.delete(id);
  if (terminalDesktop) {
    try {
      terminalDesktop.terminals.detach(id);
    } catch {}
  }
  try {
    if (view.term) view.term.dispose();
  } catch {}
  view.pane.remove();
  if (activeTerminalId === id) activeTerminalId = "";
};

const ensureTerminalView = async (info) => {
  if (terminalViews.has(info.id)) return;
  const stage = $("terminalStage");
  if (!stage) return;
  const pane = document.createElement("div");
  pane.className = "terminal-pane";
  pane.dataset.id = info.id;
  stage.appendChild(pane);
  const view = {
    pane,
    term: null,
    fit: null,
    exited: Boolean(info.exited),
    attached: false,
    attachOffset: null,
    pendingData: [],
  };
  terminalViews.set(info.id, view);
  try {
    await loadXtermAssets();
    if (!terminalViews.has(info.id)) return;
    const term = new window.Terminal({
      cursorBlink: true,
      fontFamily: 'Menlo, Monaco, "SF Mono", Consolas, "Courier New", monospace',
      fontSize: 12,
      lineHeight: 1.2,
      scrollback: 5000,
      theme: TERMINAL_THEME,
    });
    const fit = new window.FitAddon.FitAddon();
    term.loadAddon(fit);
    term.open(pane);
    term.onData((data) => {
      if (view.exited) return;
      terminalDesktop.terminals.write(info.id, data);
    });
    term.onResize(({ cols, rows }) => {
      if (view.exited) return;
      terminalDesktop.terminals.resize(info.id, cols, rows);
    });
    view.term = term;
    view.fit = fit;
    const reply = await terminalDesktop.terminals.attach(info.id);
    if (!terminalViews.has(info.id)) {
      try {
        terminalDesktop.terminals.detach(info.id);
      } catch {}
      term.dispose();
      return;
    }
    if (!reply) {
      pane.classList.add("active");
      pane.textContent = "Could not open terminal: terminal not found";
      return;
    }
    if (reply.history) term.write(reply.history);
    view.attachOffset = typeof reply.offset === "number" ? reply.offset : null;
    view.exited = Boolean(reply.exited);
    view.attached = true;
    // Output events that arrived while attach was in flight may already be
    // in the history snapshot; skip those by byte offset, then write the rest.
    const pending = view.pendingData.splice(0);
    pending.forEach((msg) => {
      if (view.attachOffset !== null && typeof msg.offset === "number" && msg.offset < view.attachOffset) {
        return;
      }
      if (msg.data) term.write(msg.data);
    });
    view.pane.classList.toggle("exited", view.exited);
    if (info.id === activeTerminalId) {
      requestAnimationFrame(() => {
        fitTerminal(info.id);
        if (view.term && !view.exited) view.term.focus();
      });
    }
  } catch (err) {
    pane.classList.add("active");
    pane.textContent = `Could not open terminal: ${err && err.message ? err.message : err}`;
  }
};

// The desktop daemon is shared by every chat, so the Terminal tab shows only
// the terminals recorded for this chat: /api/chat-terminals returns their ids
// (bridge.py keeps .chat_terminals.json). Until the ids load (or on an older
// server without the endpoint) every daemon terminal is shown.
let chatTerminalIds = null;
let lastDaemonTerminals = [];

const loadChatTerminalIds = async () => {
  try {
    const data = await getJson("/api/chat-terminals");
    if (data && Array.isArray(data.ids)) chatTerminalIds = new Set(data.ids);
  } catch {
    // keep what we had; null means show all
  }
};

const applyTerminals = (list) => {
  lastDaemonTerminals = Array.isArray(list) ? list : [];
  terminalsState = chatTerminalIds
    ? lastDaemonTerminals.filter((info) => info && chatTerminalIds.has(info.id))
    : lastDaemonTerminals;
  const ids = new Set(terminalsState.map((info) => info.id));
  [...terminalViews.keys()].forEach((id) => {
    if (!ids.has(id)) disposeTerminalView(id);
  });
  terminalsState.forEach((info) => {
    const view = terminalViews.get(info.id);
    if (view) {
      view.exited = Boolean(info.exited);
      view.pane.classList.toggle("exited", view.exited);
    }
    ensureTerminalView(info);
  });
  if (activeTerminalId && !ids.has(activeTerminalId)) activeTerminalId = "";
  if (!activeTerminalId && terminalsState.length) {
    const pick =
      [...terminalsState].reverse().find((info) => !info.exited) ||
      terminalsState[terminalsState.length - 1];
    activeTerminalId = pick.id;
  }
  terminalViews.forEach((view, id) => {
    view.pane.classList.toggle("active", id === activeTerminalId);
  });
  renderTerminalTabBar();
  requestAnimationFrame(() => fitTerminal(activeTerminalId));
};

const closeTerminal = (id) => {
  if (!terminalDesktop) return;
  terminalDesktop.terminals.kill(id).catch(() => {});
};

const createShellTerminal = async () => {
  if (!terminalDesktop || creatingShellTerminal) return;
  creatingShellTerminal = true;
  const btn = $("newTerminalBtn");
  if (btn) btn.disabled = true;
  try {
    const res = await fetch(API_BASE + "/api/terminal/new", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.id) throw new Error(data.error || `HTTP ${res.status}`);
    const list = await terminalDesktop.terminals.list();
    await loadChatTerminalIds();
    applyTerminals(list);
    selectTerminal(data.id);
  } catch (err) {
    const empty = $("terminalEmpty");
    if (empty) {
      empty.hidden = false;
      empty.textContent = `Could not start a terminal: ${err && err.message ? err.message : err}`;
    }
  } finally {
    creatingShellTerminal = false;
    if (btn) btn.disabled = false;
  }
};

const terminalsOnShow = () => {
  if (!terminalDesktop) return;
  loadChatTerminalIds()
    .then(() => terminalDesktop.terminals.list())
    .then(applyTerminals)
    .catch(() => {});
  requestAnimationFrame(() => {
    fitTerminal(activeTerminalId);
    const view = terminalViews.get(activeTerminalId);
    if (view && view.term && !view.exited) view.term.focus();
  });
};

const initTerminals = () => {
  if (!terminalDesktop) return;
  terminalDesktop.terminals.onData((msg) => {
    if (!msg || typeof msg.id !== "string") return;
    const view = terminalViews.get(msg.id);
    if (!view || !view.term) return;
    if (!view.attached) {
      view.pendingData.push(msg);
      return;
    }
    view.term.write(msg.data || "");
  });
  terminalDesktop.terminals.onChanged((payload) => {
    applyTerminals(payload && payload.terminals);
    loadChatTerminalIds()
      .then(() => applyTerminals(lastDaemonTerminals))
      .catch(() => {});
  });
  loadChatTerminalIds()
    .then(() => terminalDesktop.terminals.list())
    .then(applyTerminals)
    .catch(() => {});
  const newBtn = $("newTerminalBtn");
  if (newBtn) newBtn.addEventListener("click", createShellTerminal);
  window.addEventListener("resize", () => fitTerminal(activeTerminalId));
  window.addEventListener("focus", () => {
    const view = $("panelViewTerminal");
    if (view && !view.hidden) terminalsOnShow();
  });
  document.addEventListener("visibilitychange", () => {
    const view = $("panelViewTerminal");
    if (!document.hidden && view && !view.hidden) terminalsOnShow();
  });
  const stage = $("terminalStage");
  if (stage && window.ResizeObserver) {
    new ResizeObserver(() => fitTerminal(activeTerminalId)).observe(stage);
  }
};
