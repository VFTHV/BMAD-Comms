// Terminal target setting: where spawn opens agent terminals.
// auto = desktop app when it is running, else iTerm/Terminal;
// electron = desktop app (falls back when it is not running);
// iterm = iTerm. Saved per chat on the server (.terminal.json in the bridge).
let terminalTargetState = { target: "auto", electron: false };

const renderTerminalTarget = () => {
  document.querySelectorAll('input[name="terminalTarget"]').forEach((radio) => {
    radio.checked = radio.value === terminalTargetState.target;
  });
  const hint = $("terminalTargetHint");
  if (!hint) return;
  if (window.bmadDesktop) {
    hint.textContent =
      "Desktop app is connected: Auto and Desktop app open agent terminals in the Terminal tab. iTerm opens them in iTerm.";
  } else if (terminalTargetState.electron) {
    hint.textContent =
      "Desktop terminal host is running in the background: Auto and Desktop app open agent terminals there; reopen BMAD Comms to see them. iTerm opens them in iTerm.";
  } else {
    hint.textContent =
      "Desktop terminal host is not running: Auto and Desktop app open agent terminals in iTerm (or Terminal.app). Open the desktop app to use the Terminal tab.";
  }
};

const loadTerminalTargetSettings = async () => {
  try {
    const data = await getJson("/api/terminal-target");
    terminalTargetState = {
      target: ["auto", "electron", "iterm"].includes(data?.target) ? data.target : "auto",
      electron: Boolean(data?.electron),
    };
  } catch {
    // keep the last known state
  }
  renderTerminalTarget();
};

const saveTerminalTarget = async (target) => {
  try {
    const res = await fetch(API_BASE + "/api/terminal-target", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    terminalTargetState = {
      target: ["auto", "electron", "iterm"].includes(data?.target) ? data.target : target,
      electron: Boolean(data?.electron),
    };
    renderTerminalTarget();
  } catch (err) {
    errorText.textContent = `Terminal setting failed: ${err.message}`;
    loadTerminalTargetSettings();
  }
};

document.querySelectorAll('input[name="terminalTarget"]').forEach((radio) => {
  radio.addEventListener("change", () => {
    if (radio.checked) saveTerminalTarget(radio.value);
  });
});
loadTerminalTargetSettings();
