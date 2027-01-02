// Bottom panel tabs: Chat (composer) | Terminal | Settings | Transcriptions.
// Terminal exists only inside the desktop app (window.bmadDesktop) and is
// hidden in a plain browser.
const PANEL_NAMES = ["chat", "terminal", "settings", "transcripts"];
const PANEL_TAB_KEY = "bmad-comms-panel";
const desktopTerminalsAvailable = () =>
  Boolean(window.bmadDesktop && window.bmadDesktop.terminals && window.bmadDesktop.terminalAssetsBase);
const panelTabButtons = Array.from(document.querySelectorAll(".panel-tab"));
const panelViews = Array.from(document.querySelectorAll(".panel-view"));
let activePanel = "chat";

const setBottomPanel = (name) => {
  if (!PANEL_NAMES.includes(name)) name = "chat";
  if (name === "terminal" && !desktopTerminalsAvailable()) name = "chat";
  activePanel = name;
  panelTabButtons.forEach((tab) => {
    const on = tab.dataset.panel === name;
    tab.classList.toggle("active", on);
    tab.setAttribute("aria-selected", on ? "true" : "false");
    tab.tabIndex = on ? 0 : -1;
  });
  panelViews.forEach((view) => {
    view.hidden = view.dataset.view !== name;
  });
  if (settingsButton) {
    const settingsOpen = name === "settings";
    settingsButton.classList.toggle("filled", settingsOpen);
    settingsButton.setAttribute("aria-expanded", settingsOpen ? "true" : "false");
  }
  try { localStorage.setItem(PANEL_TAB_KEY, name); } catch {}
  if (name === "transcripts" && typeof loadTranscripts === "function") loadTranscripts();
  if (name === "settings") loadTerminalTargetSettings();
  if (name === "terminal") terminalsOnShow();
};

panelTabButtons.forEach((tab) => {
  tab.hidden = tab.dataset.panel === "terminal" && !desktopTerminalsAvailable();
  tab.addEventListener("click", () => setBottomPanel(tab.dataset.panel));
  tab.addEventListener("keydown", (ev) => {
    if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
    ev.preventDefault();
    const visible = panelTabButtons.filter((button) => !button.hidden);
    const index = visible.indexOf(tab);
    if (index < 0) return;
    const next = visible[(index + (ev.key === "ArrowRight" ? 1 : -1) + visible.length) % visible.length];
    if (next) {
      next.focus();
      setBottomPanel(next.dataset.panel);
    }
  });
});
