// Small "?" help button next to the Participants heading (it replaces the
// long hint paragraph under the cards): hover or focus shows the tip, a click
// pins it open, click again / click outside / Esc closes it.
const sidebarHelpBtn = $("sidebarHelp");
const sidebarHelpTip = $("sidebarHelpTip");
let sidebarHelpPinned = false;
const setSidebarHelp = (open) => {
  if (sidebarHelpTip.hidden !== !open) sidebarHelpTip.hidden = !open;
  const expanded = open ? "true" : "false";
  if (sidebarHelpBtn.getAttribute("aria-expanded") !== expanded) {
    sidebarHelpBtn.setAttribute("aria-expanded", expanded);
  }
};
sidebarHelpBtn.addEventListener("mouseenter", () => setSidebarHelp(true));
sidebarHelpBtn.addEventListener("mouseleave", () => {
  if (!sidebarHelpPinned) setSidebarHelp(false);
});
sidebarHelpBtn.addEventListener("focus", () => setSidebarHelp(true));
sidebarHelpBtn.addEventListener("blur", () => {
  if (!sidebarHelpPinned) setSidebarHelp(false);
});
sidebarHelpBtn.addEventListener("click", (ev) => {
  ev.stopPropagation();
  sidebarHelpPinned = !sidebarHelpPinned;
  setSidebarHelp(sidebarHelpPinned);
});
document.addEventListener("click", (ev) => {
  if (!sidebarHelpPinned) return;
  if (ev.target === sidebarHelpBtn || sidebarHelpTip.contains(ev.target)) return;
  sidebarHelpPinned = false;
  if (!sidebarHelpBtn.matches(":hover")) setSidebarHelp(false);
});
document.addEventListener("keydown", (ev) => {
  if (ev.key !== "Escape" || sidebarHelpTip.hidden) return;
  sidebarHelpPinned = false;
  setSidebarHelp(false);
});
