// BC-057: phone layout. The participants sidebar becomes a drawer opened
// from the header's hamburger, the find box opens from a search button,
// long-press on a participant opens Kick / Clear (phones have no right-click),
// and the message box grows with its text.
const phoneQuery = window.matchMedia("(max-width: 760px)");
const menuButton = $("menuButton");
const menuCount = $("menuCount");
const findToggle = $("findToggle");
const drawerBackdrop = $("drawerBackdrop");
const drawerClose = $("drawerClose");

const setDrawer = (open) => {
  document.body.classList.toggle("drawer-open", open);
  drawerBackdrop.hidden = !open;
  menuButton.setAttribute("aria-expanded", String(open));
};
menuButton.addEventListener("click", () => setDrawer(!document.body.classList.contains("drawer-open")));
drawerBackdrop.addEventListener("click", () => setDrawer(false));
drawerClose.addEventListener("click", () => setDrawer(false));
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && document.body.classList.contains("drawer-open")) setDrawer(false);
});
phoneQuery.addEventListener("change", (ev) => { if (!ev.matches) setDrawer(false); });

findToggle.addEventListener("click", () => {
  const open = !document.body.classList.contains("find-open");
  document.body.classList.toggle("find-open", open);
  findToggle.setAttribute("aria-expanded", String(open));
  if (open) findInput.focus();
  else if (findInput.value) {
    findInput.value = "";
    findInput.dispatchEvent(new Event("input", { bubbles: true }));
  }
});

// A find text restored after a reload must stay visible on a phone, where the
// find box is closed until opened.
if (findInput.value) {
  document.body.classList.add("find-open");
  findToggle.setAttribute("aria-expanded", "true");
}

// Online count on the hamburger badge, kept in step with the sidebar cards.
const updateMenuCount = () => {
  const online = agentsEl.querySelectorAll(".agent .dot.on, .agent .dot.busy").length;
  menuCount.textContent = String(online);
  menuCount.hidden = online === 0;
};
new MutationObserver(updateMenuCount).observe(agentsEl, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
updateMenuCount();

// Long-press a participant card to open the Kick / Clear menu. The click
// that follows the press is swallowed, or it would close the menu again
// (and toggle the card's filter).
let pressTimer = null;
let swallowClickUntil = 0;
document.addEventListener("click", (ev) => {
  if (Date.now() < swallowClickUntil) {
    swallowClickUntil = 0;
    ev.stopPropagation();
    ev.preventDefault();
  }
}, true);
agentsEl.addEventListener("touchstart", (ev) => {
  const card = ev.target.closest(".agent");
  if (!card || ev.touches.length !== 1) return;
  const t = ev.touches[0];
  clearTimeout(pressTimer);
  pressTimer = setTimeout(() => {
    pressTimer = null;
    swallowClickUntil = Date.now() + 1500;
    card.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: t.clientX, clientY: t.clientY }));
  }, 550);
}, { passive: true });
["touchend", "touchmove", "touchcancel"].forEach((type) =>
  agentsEl.addEventListener(type, () => { clearTimeout(pressTimer); pressTimer = null; }, { passive: true }));

// Grow the message box with its text on phones, with a short placeholder.
// (Return adds a new line on phones; see 11-composer.js.)
const desktopPlaceholder = input.placeholder;
const fitInput = () => {
  input.placeholder = phoneQuery.matches ? "Message" : desktopPlaceholder;
  input.rows = phoneQuery.matches ? 1 : 2;
  if (!phoneQuery.matches) {
    input.style.height = "";
    return;
  }
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight + 2, 140)}px`;
};
input.addEventListener("input", fitInput);
// Sending clears the box without an input event; re-fit once it is cleared.
composer.addEventListener("submit", () => [0, 250, 800, 2000].forEach((ms) => setTimeout(fitInput, ms)));
fitInput();
phoneQuery.addEventListener("change", fitInput);
