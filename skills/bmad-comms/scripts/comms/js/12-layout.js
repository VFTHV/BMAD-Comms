const layoutKey = (name) =>
  `bmad-comms-${name}-${(window.__BMAD_SESSION || "default")}`;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const applySavedLayout = () => {
  try {
    const sidebarWidth = Number(localStorage.getItem(layoutKey("sidebar")));
    const composerHeight = Number(localStorage.getItem(layoutKey("composer")));
    if (sidebarWidth) document.documentElement.style.setProperty("--sidebar-width", `${sidebarWidth}px`);
    if (composerHeight) document.documentElement.style.setProperty("--composer-height", `${composerHeight}px`);
  } catch {}
};
applySavedLayout();

const bindDrag = (handle, axis) => {
  handle.addEventListener("pointerdown", (ev) => {
    ev.preventDefault();
    handle.classList.add("dragging");
    handle.setPointerCapture(ev.pointerId);
    const start = axis === "x" ? ev.clientX : ev.clientY;
    const startSidebar = document.getElementById("sidebar").getBoundingClientRect().width;
    const startComposer = composer.getBoundingClientRect().height;
    const onMove = (moveEv) => {
      if (axis === "x") {
        const next = clamp(startSidebar + (moveEv.clientX - start), 160, Math.min(480, window.innerWidth * 0.5));
        document.documentElement.style.setProperty("--sidebar-width", `${next}px`);
      } else {
        const next = clamp(startComposer - (moveEv.clientY - start), 140, Math.min(window.innerHeight * 0.6, 520));
        document.documentElement.style.setProperty("--composer-height", `${next}px`);
      }
      if (toPopoverOpen) placeToPopover();
    };
    const onUp = () => {
      handle.classList.remove("dragging");
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      try {
        if (axis === "x") {
          localStorage.setItem(layoutKey("sidebar"), String(Math.round(document.getElementById("sidebar").getBoundingClientRect().width)));
        } else {
          localStorage.setItem(layoutKey("composer"), String(Math.round(composer.getBoundingClientRect().height)));
        }
      } catch {}
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
  });
};
bindDrag(sidebarHandle, "x");
bindDrag(composerHandle, "y");
window.addEventListener("resize", () => {
  if (toPopoverOpen) placeToPopover();
});
composer.addEventListener("scroll", () => {
  if (toPopoverOpen) placeToPopover();
}, { passive: true });

