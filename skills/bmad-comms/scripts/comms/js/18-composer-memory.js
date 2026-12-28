// BC-065: keep To, Type and the unsent text across reloads. localStorage is
// scoped to this page's host:port (one per chat); file:// pages add the port.
// Under the hub every chat shares one origin, so the key names the chat (BC-083).
const composerKey = `bmad-comms-composer${location.protocol === "file:" ? `-${DEFAULT_PORT}` : ""}${HUB_CHAT_ID ? `-${HUB_CHAT_ID}` : ""}`;

const readComposerState = () => {
  try {
    const data = JSON.parse(localStorage.getItem(composerKey) || "{}");
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
};

window.saveComposerState = () => {
  try {
    const saved = readComposerState();
    const data = {
      // Until the saved recipients are applied, keep them as they were.
      to: restoredTo ? saved.to : selectedToValues(),
      status: statusSelect.value || "message",
      text: input.value,
    };
    localStorage.setItem(composerKey, JSON.stringify(data));
  } catch {
    /* storage full or blocked: nothing to keep */
  }
};

(() => {
  const saved = readComposerState();
  if (Array.isArray(saved.to) && saved.to.length) restoredTo = saved.to.map(String);
  if (saved.status && Array.from(statusSelect.options).some((o) => o.value === saved.status)) {
    statusSelect.value = saved.status;
  }
  if (typeof saved.text === "string" && saved.text && !input.value) {
    input.value = saved.text;
    input.dispatchEvent(new Event("input"));  // lets the phone layout resize the box
  }
})();

let composerSaveTimer = 0;
input.addEventListener("input", () => {
  clearTimeout(composerSaveTimer);
  composerSaveTimer = setTimeout(window.saveComposerState, 400);
});
statusSelect.addEventListener("change", () => window.saveComposerState());
window.addEventListener("pagehide", () => window.saveComposerState());
