clearFilterButton.addEventListener("click", () => {
  if (!selectedParticipants.size && !toMeOnly) return;
  selectedParticipants.clear();
  setToMeOnly(false);
  applyFilter();
});

const agentMenu = $("agentMenu");
const kickAgentBtn = $("kickAgentBtn");
const clearAgentBtn = $("clearAgentBtn");
let menuRole = "";
let dragRole = "";
let suppressCardClick = false;

const hideAgentMenu = () => {
  agentMenu.hidden = true;
  menuRole = "";
};

agentsEl.addEventListener("click", (ev) => {
  if (suppressCardClick) {
    suppressCardClick = false;
    return;
  }
  const card = ev.target.closest(".agent");
  if (!card) return;
  const role = card.dataset.role;
  if (!role) return;
  if (selectedParticipants.has(role)) selectedParticipants.delete(role);
  else selectedParticipants.add(role);
  applyFilter();
});

agentsEl.addEventListener("contextmenu", (ev) => {
  const card = ev.target.closest(".agent");
  if (!card) return;
  ev.preventDefault();
  menuRole = card.dataset.role || "";
  if (!menuRole) return;
  agentMenu.hidden = false;
  agentMenu.style.left = `${Math.min(ev.clientX, window.innerWidth - 160)}px`;
  agentMenu.style.top = `${Math.min(ev.clientY, window.innerHeight - 88)}px`;
});

kickAgentBtn.addEventListener("click", async () => {
  const role = menuRole;
  hideAgentMenu();
  if (!role) return;
  const card = agentsEl.querySelector(`.agent[data-role="${CSS.escape(role)}"]`);
  const status = card ? card.dataset.status : "";
  const online = status === "listening" || status === "active";
  if (online && !window.confirm(`Kick ${role} out of this chat? Their messages will stay.`)) {
    return;
  }
  try {
    const res = await fetch(API_BASE + "/api/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: role,
        status: "kick",
        message: `Kicked ${role} from the chat UI. Messages are kept.`,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    await poll();
  } catch (err) {
    errorText.textContent = `Kick failed: ${err.message}`;
  }
});

clearAgentBtn.addEventListener("click", async () => {
  const role = menuRole;
  hideAgentMenu();
  if (!role) return;
  const card = agentsEl.querySelector(`.agent[data-role="${CSS.escape(role)}"]`);
  const status = card ? card.dataset.status : "";
  const online = status === "listening" || status === "active";
  const prompt = online
    ? `Clear ${role}? It is still online, so it will be kicked first. Its card and messages will be removed from the chat; a private local backup is kept.`
    : `Clear ${role}? Its card and messages will be removed from the chat; a private local backup is kept.`;
  if (!window.confirm(prompt)) return;
  try {
    const res = await fetch(API_BASE + "/api/clear", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ participant: role }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    selectedParticipants.delete(role);
    await poll();
  } catch (err) {
    errorText.textContent = `Clear failed: ${err.message}`;
  }
});

document.addEventListener("click", (ev) => {
  if (!agentMenu.hidden && !ev.target.closest("#agentMenu")) hideAgentMenu();
});
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") hideAgentMenu();
});

agentsEl.addEventListener("dragstart", (ev) => {
  const card = ev.target.closest(".agent");
  if (!card) return;
  dragRole = card.dataset.role || "";
  suppressCardClick = true;
  card.classList.add("dragging");
  if (ev.dataTransfer) {
    ev.dataTransfer.effectAllowed = "move";
    ev.dataTransfer.setData("text/plain", dragRole);
  }
});
agentsEl.addEventListener("dragend", (ev) => {
  const card = ev.target.closest(".agent");
  if (card) card.classList.remove("dragging");
  agentsEl.querySelectorAll(".agent.drag-over").forEach((node) => node.classList.remove("drag-over"));
  dragRole = "";
});
agentsEl.addEventListener("dragover", (ev) => {
  const card = ev.target.closest(".agent");
  if (!card || !dragRole) return;
  ev.preventDefault();
  card.classList.add("drag-over");
});
agentsEl.addEventListener("dragleave", (ev) => {
  const card = ev.target.closest(".agent");
  if (card) card.classList.remove("drag-over");
});
agentsEl.addEventListener("drop", (ev) => {
  const card = ev.target.closest(".agent");
  if (!card || !dragRole) return;
  ev.preventDefault();
  const targetRole = card.dataset.role;
  card.classList.remove("drag-over");
  if (!targetRole || targetRole === dragRole) return;
  const roles = Array.from(agentsEl.querySelectorAll(".agent")).map((node) => node.dataset.role);
  const from = roles.indexOf(dragRole);
  const to = roles.indexOf(targetRole);
  if (from < 0 || to < 0) return;
  roles.splice(from, 1);
  roles.splice(to, 0, dragRole);
  saveParticipantOrder(roles);
  lastAgentsSig = "";
  poll();
});

agentsEl.addEventListener("keydown", (ev) => {
  if (ev.key !== "Enter" && ev.key !== " ") return;
  const card = ev.target.closest(".agent");
  if (!card) return;
  ev.preventDefault();
  card.click();
});

