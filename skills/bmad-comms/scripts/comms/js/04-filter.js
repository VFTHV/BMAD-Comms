const applyParticipantClasses = () => {
  agentsEl.querySelectorAll(".agent").forEach((card) => {
    const role = card.dataset.role;
    const selected = selectedParticipants.has(role);
    card.classList.toggle("selected", selected);
    card.setAttribute("aria-pressed", selected ? "true" : "false");
  });
};

// The chat's filters (selected participants, find text, "Messages to me") are
// kept in localStorage and come back after a reload or restart. Keyed like the
// composer memory (BC-065): per host:port, and per chat under the hub. The
// session name is not known yet at load, so it is not used here.
const filterKey = `bmad-comms-filter${location.protocol === "file:" ? `-${DEFAULT_PORT}` : ""}${HUB_CHAT_ID ? `-${HUB_CHAT_ID}` : ""}`;
const savedFilter = (() => {
  try {
    const data = JSON.parse(localStorage.getItem(filterKey) || "{}");
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
})();
let lastSavedFilter = JSON.stringify(savedFilter);
const persistFilter = () => {
  const text = JSON.stringify({
    participants: Array.from(selectedParticipants),
    find: findInput.value || "",
    toMe: toMeOnly,
  });
  if (text === lastSavedFilter) return;
  lastSavedFilter = text;
  try { localStorage.setItem(filterKey, text); } catch {}
};

// "Messages to me": only messages that name the user among their recipients
// (a broadcast to "all" does not count).
let toMeOnly = savedFilter.toMe === true;
const setToMeOnly = (on) => { toMeOnly = on; };
if (Array.isArray(savedFilter.participants)) {
  savedFilter.participants.forEach((role) => {
    if (typeof role === "string" && role) selectedParticipants.add(role);
  });
}
if (typeof savedFilter.find === "string" && savedFilter.find) findInput.value = savedFilter.find;
const messageIsToMe = (toParts) =>
  (Array.isArray(toParts) ? toParts : parseRecipients(toParts)).includes("user");

const messageMatchesFilter = (from, toParts, selected) => {
  if (!selected.size) return true;
  if (selected.has(from || "unknown")) return true;
  const parts = Array.isArray(toParts) ? toParts : parseRecipients(toParts);
  if (parts.some((part) => part === "all" || part === "both")) return true;
  for (const role of selected) {
    if (parts.includes(role)) return true;
  }
  return false;
};

const updateFilterIndicator = () => {
  const roles = Array.from(selectedParticipants);
  if (roles.length || toMeOnly) {
    const parts = [];
    if (toMeOnly) parts.push("to me");
    if (roles.length) parts.push(roles.join(", "));
    filterPill.hidden = false;
    filterPill.textContent = `filtering: ${parts.join(" · ")}`;
    clearFilterButton.hidden = false;
  } else {
    filterPill.hidden = true;
    filterPill.textContent = "";
    clearFilterButton.hidden = true;
  }
};

const findQuery = () => (findInput.value || "").trim().toLowerCase();

const messageMatchesFind = (el) => {
  const query = findQuery();
  if (!query) return true;
  return (el.textContent || "").toLowerCase().includes(query);
};

const applyFilter = () => {
  const msgs = messagesEl.querySelectorAll(".msg");
  let visible = 0;
  let toMe = 0;
  msgs.forEach((el) => {
    let toParts = [];
    try {
      toParts = JSON.parse(el.dataset.to || "[]");
    } catch { toParts = []; }
    const isToMe = messageIsToMe(toParts);
    if (isToMe) toMe += 1;
    const match = messageMatchesFilter(el.dataset.from, toParts, selectedParticipants)
      && (!toMeOnly || isToMe)
      && messageMatchesFind(el);
    el.classList.toggle("hidden", !match);
    if (match) visible += 1;
  });
  messagesEl.querySelectorAll(".filter-empty").forEach((node) => node.remove());
  if ((selectedParticipants.size || findQuery() || toMeOnly) && msgs.length && visible === 0) {
    const empty = document.createElement("div");
    empty.className = "empty filter-empty";
    empty.textContent = findQuery()
      ? "No messages match this search."
      : (toMeOnly && !selectedParticipants.size
        ? "No messages have been sent to you yet."
        : "No messages match the selected filters.");
    messagesEl.appendChild(empty);
  }
  toMeToggle.setAttribute("aria-checked", toMeOnly ? "true" : "false");
  toMeToggle.classList.toggle("on", toMeOnly);
  toMeCount.textContent = String(toMe);
  updateFilterIndicator();
  applyParticipantClasses();
  persistFilter();
};

toMeToggle.addEventListener("click", () => {
  setToMeOnly(!toMeOnly);
  applyFilter();
});

// Show the restored filters right away, before the first poll brings messages.
applyFilter();
