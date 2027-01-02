// Resizable bottom block of the sidebar ("This computer" and "Claude usage").
// While an accordion is expanded, its top edge is a drag handle; the chosen
// height is saved per host in localStorage (layoutKey, 12-layout.js) and
// restored when an accordion opens again. The participants list takes the
// remaining height and scrolls on its own.
const sidebarBottomEl = $("sidebarBottom");
const sidebarBottomHandle = $("sidebarBottomHandle");
const sidebarBottomExpanded = () => {
  const machineOpen = !$("machine").hidden && $("machineToggle").getAttribute("aria-expanded") === "true";
  const usageOpen = !$("usage").hidden && $("usageToggle").getAttribute("aria-expanded") === "true";
  return machineOpen || usageOpen;
};
let sidebarBottomHeight = 0;
try { sidebarBottomHeight = Math.round(Number(localStorage.getItem(layoutKey("sidebar-bottom"))) || 0); } catch {}
const sidebarBottomMax = () =>
  Math.max(120, Math.round(document.getElementById("sidebar").clientHeight * 0.8));
const paintSidebarBottom = () => {
  const open = sidebarBottomExpanded();
  sidebarBottomEl.classList.toggle("has-open", open);
  // Only write hidden when it changes: setting the same value still queues an
  // attribute mutation, which the observer below would see in a loop.
  if (sidebarBottomHandle.hidden !== !open) sidebarBottomHandle.hidden = !open;
  if (open && sidebarBottomHeight > 0) {
    sidebarBottomEl.style.height = `${Math.min(sidebarBottomHeight, sidebarBottomMax())}px`;
  } else {
    sidebarBottomEl.style.height = "";
  }
};
sidebarBottomHandle.addEventListener("pointerdown", (ev) => {
  if (!sidebarBottomExpanded()) return;
  ev.preventDefault();
  sidebarBottomHandle.classList.add("dragging");
  sidebarBottomHandle.setPointerCapture(ev.pointerId);
  const startY = ev.clientY;
  const startHeight = sidebarBottomEl.getBoundingClientRect().height;
  const max = sidebarBottomMax();
  const onMove = (moveEv) => {
    const next = Math.round(Math.min(max, Math.max(64, startHeight - (moveEv.clientY - startY))));
    sidebarBottomHeight = next;
    sidebarBottomEl.style.height = `${next}px`;
  };
  const onUp = () => {
    sidebarBottomHandle.classList.remove("dragging");
    sidebarBottomHandle.removeEventListener("pointermove", onMove);
    sidebarBottomHandle.removeEventListener("pointerup", onUp);
    sidebarBottomHandle.removeEventListener("pointercancel", onUp);
    if (sidebarBottomHeight > 0) {
      try { localStorage.setItem(layoutKey("sidebar-bottom"), String(sidebarBottomHeight)); } catch {}
    }
  };
  sidebarBottomHandle.addEventListener("pointermove", onMove);
  sidebarBottomHandle.addEventListener("pointerup", onUp);
  sidebarBottomHandle.addEventListener("pointercancel", onUp);
});
new MutationObserver(paintSidebarBottom).observe(document.getElementById("sidebar"), {
  subtree: true,
  attributes: true,
  attributeFilter: ["hidden", "aria-expanded"],
});
window.addEventListener("resize", paintSidebarBottom);
paintSidebarBottom();
