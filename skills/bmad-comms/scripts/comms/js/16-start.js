loadHealth();
poll();
setInterval(poll, 1000);
setInterval(refreshMessageTimes, 5000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refreshMessageTimes();
});
initTerminals();
loadTranscripts();
let savedPanel = "chat";
try {
  savedPanel = localStorage.getItem("bmad-comms-panel") || "chat";
} catch {}
setBottomPanel(savedPanel);
