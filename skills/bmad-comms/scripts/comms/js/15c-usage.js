// #129: Claude usage in the sidebar: how much of the 5-hour and the weekly limit is
// used and when each resets. The numbers come from Claude Code's status-line data
// (bridge.py saves them, GET /api/usage serves them), so no key is used. The
// panel stays hidden until a subscription plan has reported them. A closed panel is
// read once, to know whether there is data, then only while it is open.
const usageBox = $("usage");
const USAGE_EVERY_MS = 30000;
let usageBusy = false;
let usageChecked = false;

const usageRemaining = (seconds) => {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
};

const setUsageRow = (id, windowData, now) => {
  const row = $(id);
  if (!windowData) { row.hidden = true; return false; }
  row.hidden = false;
  const ended = windowData.resets_at && windowData.resets_at <= now;
  row.querySelector(".machine-value").textContent = ended ? "reset" : `${Math.round(windowData.percent)}%`;
  const left = windowData.resets_at && !ended ? `Resets in ${usageRemaining(windowData.resets_at - now)}` : "";
  const when = windowData.resets_at ? ` (${new Date(windowData.resets_at * 1000).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })})` : "";
  row.querySelector(".usage-reset").textContent = ended ? "window ended, waiting for the next update" : left;
  row.title = left ? `${left}${when}` : "";
  const fill = row.querySelector(".machine-bar i");
  fill.style.width = `${ended ? 0 : Math.max(0, Math.min(100, windowData.percent))}%`;
  fill.className = ended ? "" : bandClass(windowData.percent, 70, 90);
  return true;
};

const renderUsage = (u) => {
  const now = u.now || Math.floor(Date.now() / 1000);
  const a = setUsageRow("usageFive", u.five_hour, now);
  const b = setUsageRow("usageWeek", u.seven_day, now);
  const ago = u.seen ? Math.max(0, now - u.seen) : null;
  $("usageSeen").textContent = ago == null ? "" : ago < 90 ? "Updated just now" : `Updated ${usageRemaining(ago)} ago`;
  usageBox.hidden = !(a || b);
};

const refreshUsage = async () => {
  if (usageBusy || document.hidden || (!usageAcc.open && usageChecked)) return;
  usageBusy = true;
  try {
    renderUsage(await getJson("/api/usage"));
    usageChecked = true;
  } catch {
    // keep the last numbers; the next poll tries again
  } finally {
    usageBusy = false;
  }
};

const usageAcc = bindAccordion($("usageToggle"), $("usageBody"), "usage", () => refreshUsage());
refreshUsage();
setInterval(refreshUsage, USAGE_EVERY_MS);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshUsage(); });
