composer.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  let message = input.value.trim();
  if (!message && !pendingAttachments.length) {
    input.focus();
    return;
  }
  if (!message) {
    const names = pendingAttachments.map((item) => item.name).join(", ");
    message = `Attached ${pendingAttachments.length === 1 ? "image" : "images"}: ${names}`;
  }
  sendButton.disabled = true;
  errorText.textContent = "";
  try {
    const attachments = await uploadPendingAttachments();
    const res = await fetch(API_BASE + "/api/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: selectedToPayload(),
        status: statusSelect.value || "message",
        message,
        attachments,
        ...(replyTo ? { reply_to: replyTo.seq } : {}),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    input.value = "";
    clearReply();
    if (window.saveComposerState) window.saveComposerState();
    pendingAttachments.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    pendingAttachments.length = 0;
    renderPendingAttachments();
    input.focus();
    await poll();
  } catch (err) {
    errorText.textContent = `Send failed: ${err.message}`;
  } finally {
    sendButton.disabled = false;
  }
});

// BC-058: on a phone, Return adds a new line; only the send button sends.
const phoneLayout = window.matchMedia("(max-width: 760px)");
input.addEventListener("keydown", (ev) => {
  if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing && !phoneLayout.matches) {
    ev.preventDefault();
    composer.requestSubmit();
  }
});

const CYCLE_TYPES = ["message", "question", "instruction"];
const isTypeCycleHotkey = (ev) => {
  if (!(ev.metaKey || ev.ctrlKey) || ev.altKey) return false;
  return ev.key === ">" || (ev.shiftKey && (ev.key === "." || ev.code === "Period"));
};
input.addEventListener("keydown", (ev) => {
  if (!isTypeCycleHotkey(ev)) return;
  ev.preventDefault();
  const current = statusSelect.value;
  const index = CYCLE_TYPES.indexOf(current);
  statusSelect.value = CYCLE_TYPES[(index + 1) % CYCLE_TYPES.length];
  if (window.saveComposerState) window.saveComposerState();
});

findInput.addEventListener("input", () => applyFilter());
jumpLatest.addEventListener("click", () => smoothScrollToLatest());
messagesEl.addEventListener("scroll", () => {
  if (isNearBottom()) unseenBelow = 0;
  updateJumpLatest();
}, { passive: true });

