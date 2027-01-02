// Header panel toggles (VS Code style): the participants sidebar (Cmd/Ctrl+B)
// and the bottom panel with Chat, Terminal, Settings and Transcriptions
// (Cmd/Ctrl+I). Both open/closed states are saved per host in localStorage.
const sidebarToggleBtn = $("toggleSidebarBtn");
const bottomToggleBtn = $("toggleBottomBtn");
const SIDEBAR_OPEN_KEY = layoutKey("sidebar-open");
const BOTTOM_OPEN_KEY = layoutKey("bottom-panel-open");

let sidebarOpen = true;
let bottomOpen = true;
try { sidebarOpen = localStorage.getItem(SIDEBAR_OPEN_KEY) !== "0"; } catch {}
try { bottomOpen = localStorage.getItem(BOTTOM_OPEN_KEY) !== "0"; } catch {}

const paintSidebarToggle = () => {
  document.body.classList.toggle("sidebar-collapsed", !sidebarOpen);
  if (!sidebarToggleBtn) return;
  sidebarToggleBtn.setAttribute("aria-pressed", sidebarOpen ? "true" : "false");
  sidebarToggleBtn.title = `${sidebarOpen ? "Hide" : "Show"} participants sidebar (Cmd/Ctrl+B)`;
  sidebarToggleBtn.setAttribute("aria-label", `${sidebarOpen ? "Hide" : "Show"} participants sidebar`);
};

const paintBottomToggle = () => {
  bottomPanel.hidden = !bottomOpen;
  if (!bottomToggleBtn) return;
  bottomToggleBtn.setAttribute("aria-pressed", bottomOpen ? "true" : "false");
  bottomToggleBtn.title = `${bottomOpen ? "Hide" : "Show"} bottom panel (Cmd/Ctrl+I)`;
  bottomToggleBtn.setAttribute("aria-label", `${bottomOpen ? "Hide" : "Show"} bottom panel`);
};

const setSidebarOpen = (open, save = true) => {
  sidebarOpen = Boolean(open);
  paintSidebarToggle();
  if (save) {
    try { localStorage.setItem(SIDEBAR_OPEN_KEY, sidebarOpen ? "1" : "0"); } catch {}
  }
};

const setBottomOpen = (open, save = true) => {
  bottomOpen = Boolean(open);
  paintBottomToggle();
  if (save) {
    try { localStorage.setItem(BOTTOM_OPEN_KEY, bottomOpen ? "1" : "0"); } catch {}
  }
  if (bottomOpen && typeof terminalsOnShow === "function") {
    if (typeof panelActiveList === "function" && panelActiveList().includes("terminal")) terminalsOnShow();
  }
};

sidebarToggleBtn?.addEventListener("click", () => setSidebarOpen(!sidebarOpen));
bottomToggleBtn?.addEventListener("click", () => setBottomOpen(!bottomOpen));

document.addEventListener("keydown", (ev) => {
  if (ev.defaultPrevented || ev.altKey || ev.shiftKey) return;
  if (!(ev.metaKey || ev.ctrlKey)) return;
  const key = ev.key.toLowerCase();
  if (key !== "b" && key !== "i") return;
  const target = ev.target;
  if (
    target && target !== input && target.closest &&
    target.closest("input, textarea, select, [contenteditable='true'], .panel-terminal")
  ) return;
  ev.preventDefault();
  if (key === "b") setSidebarOpen(!sidebarOpen);
  else setBottomOpen(!bottomOpen);
});

paintSidebarToggle();
paintBottomToggle();
