// Bottom panel: Chat (composer), Terminal, Settings, Transcriptions.
// Tabs are multi-select toggle pills: each active tab shows its pane side by
// side in tab order. Drag a tab to reorder (the panes follow the tab order);
// drag the divider between two panes to resize them. Order, active tabs and
// sizes are saved in localStorage per host, like the panel height.
// Terminal exists only inside the desktop app (window.bmadDesktop) and is
// hidden in a plain browser.
const PANEL_NAMES = ["chat", "terminal", "settings", "transcripts"];
const PANEL_STATE_KEY = "bmad-comms-panel-layout";
const LEGACY_PANEL_KEY = "bmad-comms-panel";
const desktopTerminalsAvailable = () =>
  Boolean(window.bmadDesktop && window.bmadDesktop.terminals && window.bmadDesktop.terminalAssetsBase);
const panelTabButtons = Array.from(document.querySelectorAll(".panel-tab"));
const panelViews = Array.from(document.querySelectorAll(".panel-view"));
const panelTabsEl = document.querySelector(".panel-tabs");
const panelBodyEl = $("panelBody") || document.querySelector(".panel-body");
const splitHandles = [];

const defaultPanelState = () => ({
  order: PANEL_NAMES.slice(),
  active: ["chat"],
  weights: { chat: 1, terminal: 1, settings: 1, transcripts: 1 },
});
let panelState = defaultPanelState();

const panelAvailable = (name) => name !== "terminal" || desktopTerminalsAvailable();
const viewForPanel = (name) => panelViews.find((view) => view.dataset.view === name);
const tabForPanel = (name) => panelTabButtons.find((tab) => tab.dataset.panel === name);
const panelWeight = (name) => {
  const w = Number(panelState.weights[name]);
  return Number.isFinite(w) && w > 0 ? w : 1;
};
const panelActiveList = () =>
  panelState.order.filter((name) => panelState.active.includes(name) && panelAvailable(name));

const sanitizePanelState = (raw) => {
  const state = defaultPanelState();
  if (!raw || typeof raw !== "object") return state;
  const order = Array.isArray(raw.order)
    ? raw.order.filter((name) => PANEL_NAMES.includes(name))
    : [];
  PANEL_NAMES.forEach((name) => {
    if (!order.includes(name)) order.push(name);
  });
  state.order = order;
  state.active = Array.isArray(raw.active)
    ? [...new Set(raw.active.filter((name) => PANEL_NAMES.includes(name)))]
    : [];
  if (raw.weights && typeof raw.weights === "object") {
    PANEL_NAMES.forEach((name) => {
      const w = Number(raw.weights[name]);
      if (Number.isFinite(w) && w > 0) state.weights[name] = w;
    });
  }
  return state;
};

const loadPanelState = () => {
  try {
    const raw = localStorage.getItem(PANEL_STATE_KEY);
    if (raw) return sanitizePanelState(JSON.parse(raw));
    // Older pages saved the single open tab under bmad-comms-panel.
    const legacy = localStorage.getItem(LEGACY_PANEL_KEY);
    if (legacy && PANEL_NAMES.includes(legacy) && panelAvailable(legacy)) {
      const state = defaultPanelState();
      state.active = [legacy];
      return state;
    }
  } catch {}
  return defaultPanelState();
};

const savePanelState = () => {
  try {
    localStorage.setItem(PANEL_STATE_KEY, JSON.stringify(panelState));
  } catch {}
};

const ensureSplitHandles = () => {
  while (splitHandles.length < PANEL_NAMES.length - 1) {
    const handle = document.createElement("div");
    handle.className = "panel-split-handle";
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-orientation", "vertical");
    handle.title = "Drag to resize";
    handle.hidden = true;
    bindSplitHandle(handle);
    panelBodyEl.appendChild(handle);
    splitHandles.push(handle);
  }
};

const renderPanelLayout = () => {
  const active = panelActiveList();
  ensureSplitHandles();
  panelState.order.forEach((name) => {
    const tab = tabForPanel(name);
    if (!tab) return;
    const available = panelAvailable(name);
    tab.hidden = !available;
    const on = active.includes(name);
    tab.classList.toggle("active", on);
    tab.setAttribute("aria-pressed", on ? "true" : "false");
    tab.tabIndex = available ? 0 : -1;
    if (available && panelTabsEl) panelTabsEl.appendChild(tab);
  });
  panelViews.forEach((view) => {
    const name = view.dataset.view;
    if (!PANEL_NAMES.includes(name)) return;
    const on = active.includes(name);
    view.hidden = !on;
    view.style.order = String(panelState.order.indexOf(name) * 2);
    if (on) view.style.flexGrow = String(panelWeight(name));
  });
  splitHandles.forEach((handle, i) => {
    const left = active[i];
    const right = active[i + 1];
    const between = left && right;
    handle.hidden = !between;
    if (!between) {
      delete handle.dataset.left;
      delete handle.dataset.right;
      return;
    }
    handle.dataset.left = left;
    handle.dataset.right = right;
    handle.style.order = String(Math.min(panelState.order.indexOf(left), panelState.order.indexOf(right)) * 2 + 1);
    handle.setAttribute("aria-label", `Resize ${left} and ${right}`);
  });
  if (settingsButton) {
    const settingsOpen = active.includes("settings");
    settingsButton.classList.toggle("filled", settingsOpen);
    settingsButton.setAttribute("aria-expanded", settingsOpen ? "true" : "false");
  }
};

const syncPanelSideEffects = (names) => {
  if (names.includes("transcripts") && typeof loadTranscripts === "function") loadTranscripts();
  if (names.includes("settings") && typeof loadTerminalTargetSettings === "function") loadTerminalTargetSettings();
  if (names.includes("terminal") && typeof terminalsOnShow === "function") terminalsOnShow();
};

const setPanelActive = (name, on) => {
  if (!PANEL_NAMES.includes(name) || !panelAvailable(name)) return;
  const isActive = panelState.active.includes(name);
  if (on === isActive) return;
  if (on) {
    panelState.active = [...panelState.active, name];
  } else {
    const remaining = panelActiveList().filter((item) => item !== name);
    if (!remaining.length) return; // keep at least one pane visible
    panelState.active = panelState.active.filter((item) => item !== name);
  }
  savePanelState();
  renderPanelLayout();
  if (on) syncPanelSideEffects([name]);
};

const togglePanel = (name) => setPanelActive(name, !panelState.active.includes(name));

const showOnlyPanel = (name) => {
  if (!PANEL_NAMES.includes(name) || !panelAvailable(name)) name = "chat";
  panelState.active = [name];
  savePanelState();
  renderPanelLayout();
  syncPanelSideEffects([name]);
};

const restorePanelLayout = () => {
  panelState = loadPanelState();
  panelState.active = panelState.active.filter((name) => panelAvailable(name));
  if (!panelState.active.length) panelState.active = ["chat"];
  savePanelState();
  renderPanelLayout();
  syncPanelSideEffects(panelActiveList());
};

// Drag a divider to resize the two panes next to it (widths in a row, heights
// when the panel stacks vertically on a phone).
function bindSplitHandle(handle) {
  handle.addEventListener("pointerdown", (ev) => {
    const leftName = handle.dataset.left;
    const rightName = handle.dataset.right;
    const leftView = viewForPanel(leftName);
    const rightView = viewForPanel(rightName);
    if (!leftName || !rightName || !leftView || !rightView) return;
    ev.preventDefault();
    handle.classList.add("dragging");
    handle.setPointerCapture(ev.pointerId);
    const column = getComputedStyle(panelBodyEl).flexDirection === "column";
    const leftRect = leftView.getBoundingClientRect();
    const rightRect = rightView.getBoundingClientRect();
    const start = column ? ev.clientY : ev.clientX;
    const startLeft = column ? leftRect.height : leftRect.width;
    const pair = startLeft + (column ? rightRect.height : rightRect.width);
    if (pair <= 0) return;
    const pairWeight = panelWeight(leftName) + panelWeight(rightName);
    const minPx = Math.min(140, pair * 0.25);
    const onMove = (moveEv) => {
      const pos = column ? moveEv.clientY : moveEv.clientX;
      const nextLeft = clamp(startLeft + (pos - start), minPx, pair - minPx);
      panelState.weights[leftName] = pairWeight * (nextLeft / pair);
      panelState.weights[rightName] = pairWeight - panelState.weights[leftName];
      leftView.style.flexGrow = String(panelState.weights[leftName]);
      rightView.style.flexGrow = String(panelState.weights[rightName]);
    };
    const onUp = () => {
      handle.classList.remove("dragging");
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
      savePanelState();
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  });
}

// Drag a tab onto another tab to move it to that spot; the panes follow.
let dragPanel = "";
let suppressPanelClick = false;
let suppressPanelClickTimer = null;

if (panelTabsEl) {
  panelTabsEl.addEventListener("dragstart", (ev) => {
    const tab = ev.target.closest(".panel-tab");
    if (!tab || tab.hidden) return;
    dragPanel = tab.dataset.panel || "";
    suppressPanelClick = true;
    tab.classList.add("dragging");
    if (ev.dataTransfer) {
      ev.dataTransfer.effectAllowed = "move";
      ev.dataTransfer.setData("text/plain", dragPanel);
    }
  });
  panelTabsEl.addEventListener("dragend", (ev) => {
    const tab = ev.target.closest(".panel-tab");
    if (tab) tab.classList.remove("dragging");
    panelTabsEl.querySelectorAll(".panel-tab.drag-over").forEach((node) => node.classList.remove("drag-over"));
    dragPanel = "";
    clearTimeout(suppressPanelClickTimer);
    suppressPanelClickTimer = setTimeout(() => { suppressPanelClick = false; }, 150);
  });
  panelTabsEl.addEventListener("dragover", (ev) => {
    const tab = ev.target.closest(".panel-tab");
    if (!tab || tab.hidden || !dragPanel || tab.dataset.panel === dragPanel) return;
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = "move";
    tab.classList.add("drag-over");
  });
  panelTabsEl.addEventListener("dragleave", (ev) => {
    const tab = ev.target.closest(".panel-tab");
    if (tab) tab.classList.remove("drag-over");
  });
  panelTabsEl.addEventListener("drop", (ev) => {
    const tab = ev.target.closest(".panel-tab");
    if (!tab || !dragPanel) return;
    ev.preventDefault();
    tab.classList.remove("drag-over");
    const targetPanel = tab.dataset.panel;
    if (!targetPanel || targetPanel === dragPanel) return;
    const order = panelState.order.slice();
    const from = order.indexOf(dragPanel);
    const to = order.indexOf(targetPanel);
    if (from < 0 || to < 0) return;
    order.splice(from, 1);
    order.splice(to, 0, dragPanel);
    panelState.order = order;
    dragPanel = "";
    savePanelState();
    renderPanelLayout();
  });
}

panelTabButtons.forEach((tab) => {
  tab.addEventListener("click", () => {
    if (suppressPanelClick) {
      suppressPanelClick = false;
      clearTimeout(suppressPanelClickTimer);
      return;
    }
    togglePanel(tab.dataset.panel);
  });
  tab.addEventListener("keydown", (ev) => {
    if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
    ev.preventDefault();
    const visible = Array.from(panelTabsEl ? panelTabsEl.querySelectorAll(".panel-tab") : panelTabButtons)
      .filter((button) => !button.hidden);
    const index = visible.indexOf(tab);
    if (index < 0) return;
    const next = visible[(index + (ev.key === "ArrowRight" ? 1 : -1) + visible.length) % visible.length];
    if (next) next.focus();
  });
});
