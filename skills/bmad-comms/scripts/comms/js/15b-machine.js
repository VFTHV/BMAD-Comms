// #118: "This computer" panel at the bottom of the sidebar. Reads /api/machine
// every 5 seconds (not while the tab is hidden) and shows CPU, GPU, memory,
// disk and the agent programs. A number the server could not read hides its row.
const machineBox = $("machine");
const MACHINE_EVERY_MS = 5000;
let machineTimer = null;
let machineBusy = false;

// #127, #129: a sidebar panel that opens and closes; the state is kept per chat in
// localStorage (keyed like the filter, 04-filter.js). Closed by default.
const bindAccordion = (toggleEl, bodyEl, name, onOpen) => {
  const key = `bmad-comms-${name}-open${location.protocol === "file:" ? `-${DEFAULT_PORT}` : ""}${HUB_CHAT_ID ? `-${HUB_CHAT_ID}` : ""}`;
  const acc = { open: false };
  try { acc.open = localStorage.getItem(key) === "1"; } catch {}
  const paint = () => {
    toggleEl.setAttribute("aria-expanded", acc.open ? "true" : "false");
    bodyEl.hidden = !acc.open;
  };
  paint();
  toggleEl.addEventListener("click", () => {
    acc.open = !acc.open;
    try { localStorage.setItem(key, acc.open ? "1" : "0"); } catch {}
    paint();
    if (acc.open && onOpen) onOpen();
  });
  return acc;
};

const gigabytes = (bytes) => {
  const gb = bytes / 1073741824;
  return gb >= 100 ? gb.toFixed(0) : gb.toFixed(1);
};
const bandClass = (percent, warnAt = 70, badAt = 90) => (percent >= badAt ? "bad" : percent >= warnAt ? "warn" : "");

const setMachineRow = (id, percent, text, title, warnAt, badAt) => {
  const row = $(id);
  if (percent == null) { row.hidden = true; return null; }
  row.hidden = false;
  row.querySelector(".machine-value").textContent = text;
  row.title = title || "";
  const fill = row.querySelector(".machine-bar i");
  fill.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  fill.className = bandClass(percent, warnAt, badAt);
  return row;
};

const renderMachine = (m) => {
  let any = false;
  if (m.cpu) {
    any = true;
    const row = setMachineRow("machineCpu", m.cpu.percent, `${Math.round(m.cpu.percent)}% · ${m.cpu_count} cores`,
      m.load ? `Load average (1, 5, 15 min): ${m.load.join(", ")}` : "");
    const bars = row.querySelector(".machine-cores");
    while (bars.children.length < m.cpu.cores.length) bars.appendChild(document.createElement("i"));
    while (bars.children.length > m.cpu.cores.length) bars.lastChild.remove();
    m.cpu.cores.forEach((pct, i) => { bars.children[i].style.height = `${Math.max(6, pct)}%`; bars.children[i].title = `Core ${i + 1}: ${Math.round(pct)}%`; });
  } else {
    $("machineCpu").hidden = true;
  }
  if (m.gpu) {
    any = true;
    setMachineRow("machineGpu", m.gpu.percent, `${Math.round(m.gpu.percent)}%${m.gpu.cores ? ` · ${m.gpu.cores} cores` : ""}`, "How busy the graphics chip is");
  } else {
    $("machineGpu").hidden = true;
  }
  if (m.memory) {
    any = true;
    const percent = (100 * m.memory.used) / m.memory.total;
    const swap = m.memory.swap_used ? `, ${gigabytes(m.memory.swap_used)} GB swapped to disk` : "";
    const level = m.memory.pressure === "critical" ? 100 : m.memory.pressure === "warning" ? 80 : 0;
    const row = setMachineRow("machineMem", percent, `${gigabytes(m.memory.used)} / ${gigabytes(m.memory.total)} GB`,
      `Memory pressure: ${m.memory.pressure || "unknown"}${swap}`, 75, 90);
    if (level) row.querySelector(".machine-bar i").className = level >= 100 ? "bad" : "warn";
    row.querySelector(".machine-label").textContent = m.memory.pressure && m.memory.pressure !== "normal" ? `Memory (${m.memory.pressure})` : "Memory";
  } else {
    $("machineMem").hidden = true;
  }
  if (m.disk) {
    any = true;
    const usedPercent = 100 * (1 - m.disk.free / m.disk.total);
    setMachineRow("machineDisk", usedPercent, `${gigabytes(m.disk.free)} GB free`, `Free space on the main disk: ${gigabytes(m.disk.free)} of ${gigabytes(m.disk.total)} GB`, 85, 95);
  } else {
    $("machineDisk").hidden = true;
  }
  const agents = $("machineAgents");
  if (m.agents) {
    any = true;
    agents.hidden = false;
    agents.textContent = m.agents.count
      ? `${m.agents.count} agent program${m.agents.count === 1 ? "" : "s"} running (all chats): ${Math.round(m.agents.cpu)}% CPU, ${gigabytes(m.agents.memory)} GB`
      : "No agent programs running";
  } else {
    agents.hidden = true;
  }
  machineBox.hidden = !any;
};

let machineChecked = false;   // closed: read once to learn whether the panel has data, then only when open
const refreshMachine = async () => {
  if (machineBusy || document.hidden || (!machineAcc.open && machineChecked)) return;
  machineBusy = true;
  try {
    renderMachine(await getJson("/api/machine"));
    machineChecked = true;
  } catch (err) {
    // An older chat server has no /api/machine: keep the panel hidden.
  } finally {
    machineBusy = false;
  }
};

const machineAcc = bindAccordion($("machineToggle"), $("machineBody"), "machine", () => refreshMachine());
refreshMachine();
machineTimer = setInterval(refreshMachine, MACHINE_EVERY_MS);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshMachine(); });
