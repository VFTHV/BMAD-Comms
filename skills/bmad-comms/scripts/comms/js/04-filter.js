const applyParticipantClasses = () => {
  agentsEl.querySelectorAll(".agent").forEach((card) => {
    const role = card.dataset.role;
    const selected = selectedParticipants.has(role);
    card.classList.toggle("selected", selected);
    card.setAttribute("aria-pressed", selected ? "true" : "false");
  });
};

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
  if (roles.length) {
    filterPill.hidden = false;
    filterPill.textContent = `filtering: ${roles.join(", ")}`;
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
  msgs.forEach((el) => {
    let toParts = [];
    try {
      toParts = JSON.parse(el.dataset.to || "[]");
    } catch { toParts = []; }
    const match = messageMatchesFilter(el.dataset.from, toParts, selectedParticipants)
      && messageMatchesFind(el);
    el.classList.toggle("hidden", !match);
    if (match) visible += 1;
  });
  messagesEl.querySelectorAll(".filter-empty").forEach((node) => node.remove());
  if ((selectedParticipants.size || findQuery()) && msgs.length && visible === 0) {
    const empty = document.createElement("div");
    empty.className = "empty filter-empty";
    empty.textContent = findQuery()
      ? "No messages match this search."
      : "No messages match the selected participants.";
    messagesEl.appendChild(empty);
  }
  updateFilterIndicator();
  applyParticipantClasses();
};

