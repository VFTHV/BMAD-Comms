// #111: Reply button. Pressing it on a message card marks the next message you
// send as a reply to that message: the composer shows "Replying to #N", the
// recipient switches to that message's sender, and the message goes out with
// `reply_to: N` (the same field `bridge.py send --reply-to` sets), which agents
// see on the record. A card that answers another shows a "re #N" link to it.
const replyChip = $("replyChip");
let replyTo = null;   // { seq, from, text } while a reply is being written

const renderReplyChip = () => {
  messagesEl.querySelectorAll(".msg.replying").forEach((el) => el.classList.remove("replying"));
  if (!replyTo) {
    replyChip.hidden = true;
    replyChip.textContent = "";
    return;
  }
  const label = document.createElement("span");
  label.className = "reply-label";
  label.textContent = `↩ Replying to #${replyTo.seq} from ${replyTo.from}`;
  const snippet = document.createElement("span");
  snippet.className = "reply-snippet";
  snippet.textContent = replyTo.text;
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "reply-cancel";
  cancel.setAttribute("aria-label", "Cancel reply");
  cancel.title = "Cancel reply (Esc)";
  cancel.textContent = "✕";
  cancel.addEventListener("click", () => { clearReply(); input.focus(); });
  replyChip.replaceChildren(label, snippet, cancel);
  replyChip.hidden = false;
  const card = messagesEl.querySelector(`.msg[data-seq="${CSS.escape(String(replyTo.seq))}"]`);
  if (card) card.classList.add("replying");
};

const clearReply = () => {
  if (!replyTo) return;
  replyTo = null;
  renderReplyChip();
};

const startReply = (msgEl) => {
  const seq = Number(msgEl.dataset.seq);
  if (!seq) return;
  const from = msgEl.dataset.from || "unknown";
  const text = messageText(msgEl, false).replace(/\s+/g, " ").trim();
  replyTo = { seq, from, text: text.length > 90 ? `${text.slice(0, 90).trimEnd()}…` : text };
  // Answer the sender; a reply to your own message keeps the recipients as they are.
  if (from !== "user" && Array.from(toSelect.options).some((option) => option.value === from)) {
    setToSelection([from]);
  }
  renderReplyChip();
  input.focus();
};

input.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && replyTo && !ev.isComposing) {
    ev.preventDefault();
    clearReply();
  }
});

// "re #N" on a card jumps to the message it answers.
messagesEl.addEventListener("click", (ev) => {
  const ref = ev.target.closest(".reply-ref");
  if (!ref) return;
  const target = messagesEl.querySelector(`.msg[data-seq="${CSS.escape(ref.dataset.replyRef)}"]`);
  if (!target || target.classList.contains("hidden")) {
    ref.title = `Message #${ref.dataset.replyRef} is not shown (cleared or filtered out)`;
    return;
  }
  const wrap = messagesEl.getBoundingClientRect();
  const box = target.getBoundingClientRect();
  const top = messagesEl.scrollTop + (box.top - wrap.top) - Math.max(16, (wrap.height - box.height) / 2);
  animateScroll(() => Math.max(0, top)).then(() => {
    target.classList.remove("flash");
    void target.offsetWidth;   // restart the highlight if it is pressed again
    target.classList.add("flash");
    setTimeout(() => target.classList.remove("flash"), 1400);
  });
});
