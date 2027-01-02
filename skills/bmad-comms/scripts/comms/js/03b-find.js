// #114: WhatsApp-style search. Typing in the find box highlights the matches
// inside the message cards (it no longer hides the other messages), shows
// "3 of 12" to the right of the box, and the up / down arrows (or Enter,
// Shift+Enter, the arrow keys) step to the previous (older) / next (newer)
// match and scroll it into view. It starts on the newest match and wraps around.
// The participant and "Messages to me" filters still hide messages; hidden
// messages are not counted. applyFilter() (04-filter.js) calls updateFind().
const findCount = $("findCount");
const findPrev = $("findPrev");
const findNext = $("findNext");
const findClear = $("findClear");
const FIND_MAX_MARKS = 5000;   // more than this and the count shows "5000+"

let findMarkedQuery = "";      // the text the cards are currently marked for
let findHits = [];             // counted <mark>s in visible cards, oldest first
let findCurrentEl = null;      // the mark the arrows are on
let findJumpPending = false;   // set by typing: scroll to the newest match once

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const unmarkFind = (root) => {
  const parents = new Set();
  root.querySelectorAll("mark.find-hit").forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    parent.replaceChild(document.createTextNode(mark.textContent), mark);
    parents.add(parent);
  });
  parents.forEach((parent) => parent.normalize());   // glue the split text back
};

// Wraps every match under `container` in <mark>. Stars of a {{secret}}, buttons
// and earlier marks are skipped. `dup` marks the copy in a collapsed message's
// preview: shown, but not counted (the full text holds the counted ones).
const markTextIn = (container, re, dup, budget) => {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.parentElement && node.parentElement.closest("mark, .secret, button, script, style")
      ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach((node) => {
    if (budget.left <= 0) return;
    const text = node.nodeValue;
    re.lastIndex = 0;
    let match;
    let last = 0;
    let frag = null;
    while (budget.left > 0 && (match = re.exec(text))) {
      frag = frag || document.createDocumentFragment();
      if (match.index > last) frag.appendChild(document.createTextNode(text.slice(last, match.index)));
      const mark = document.createElement("mark");
      mark.className = dup ? "find-hit find-dup" : "find-hit";
      mark.textContent = match[0];
      frag.appendChild(mark);
      last = match.index + match[0].length;
      if (!dup) budget.left -= 1;
    }
    if (frag) {
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      node.parentNode.replaceChild(frag, node);
    }
  });
};

const markFindMessage = (card, re, budget) => {
  card.dataset.findQ = findMarkedQuery;
  const body = card.querySelector(".msg-body");
  if (!body) return;
  const full = body.querySelector(".msg-full");
  if (full) {
    markTextIn(full, re, false, budget);
    const preview = body.querySelector(".msg-preview");
    if (preview) markTextIn(preview, re, true, budget);
  } else {
    markTextIn(body, re, false, budget);
  }
};

const paintFindCurrent = () => {
  messagesEl.querySelectorAll("mark.find-current").forEach((el) => el.classList.remove("find-current"));
  if (findCurrentEl) findCurrentEl.classList.add("find-current");
};

const renderFindCount = (overflow) => {
  findClear.hidden = !findInput.value;   // #116: the x shows while there is text
  const query = findQuery();
  const total = findHits.length;
  findCount.hidden = !query;
  findPrev.disabled = findNext.disabled = !query || total === 0;
  if (!query) return;
  const index = findHits.indexOf(findCurrentEl);
  findCount.textContent = total ? `${index + 1} of ${total}${overflow ? "+" : ""}` : "No results";
  findCount.classList.toggle("none", total === 0);
};

// Brings a match into view: opens a collapsed message first, then scrolls it to
// the middle of the list.
const revealFind = (mark, animate) => {
  const card = mark.closest(".msg");
  if (card && card.querySelector(".msg-body.collapsed")) {
    const more = card.querySelector(".msg-more");
    if (more) more.click();
  }
  const centerTop = () => {
    const wrap = messagesEl.getBoundingClientRect();
    const box = mark.getBoundingClientRect();
    return Math.max(0, messagesEl.scrollTop + (box.top - wrap.top) - (wrap.height - box.height) / 2);
  };
  if (animate) {
    animateScroll(centerTop);
  } else {
    cancelScrollAnimation();
    messagesEl.scrollTop = centerTop();
  }
};

const updateFind = () => {
  const query = findQuery();
  const jump = findJumpPending;
  findJumpPending = false;
  if (!query) {
    if (findMarkedQuery) {
      unmarkFind(messagesEl);
      messagesEl.querySelectorAll(".msg[data-find-q]").forEach((card) => delete card.dataset.findQ);
    }
    findMarkedQuery = "";
    findHits = [];
    findCurrentEl = null;
    renderFindCount(false);
    return;
  }
  if (query !== findMarkedQuery) {
    unmarkFind(messagesEl);
    messagesEl.querySelectorAll(".msg[data-find-q]").forEach((card) => delete card.dataset.findQ);
    findMarkedQuery = query;
    findCurrentEl = null;
  }
  // Only cards not yet marked for this text are walked, so a new message costs one card.
  const re = new RegExp(escapeRegExp(query), "gi");
  const budget = { left: FIND_MAX_MARKS - messagesEl.querySelectorAll("mark.find-hit:not(.find-dup)").length };
  messagesEl.querySelectorAll(".msg").forEach((card) => {
    if (card.dataset.findQ !== query) markFindMessage(card, re, budget);
  });
  findHits = Array.from(messagesEl.querySelectorAll(".msg:not(.hidden) mark.find-hit:not(.find-dup)"));
  if (!findHits.includes(findCurrentEl)) findCurrentEl = findHits[findHits.length - 1] || null;
  paintFindCurrent();
  renderFindCount(budget.left <= 0);
  if (jump && findCurrentEl) revealFind(findCurrentEl, false);
};

// delta -1: the previous (older) match, +1: the next (newer) one; wraps around.
const gotoFind = (delta) => {
  const total = findHits.length;
  if (!total) return;
  const index = findHits.indexOf(findCurrentEl);
  findCurrentEl = findHits[index < 0 ? total - 1 : (index + delta + total) % total];
  paintFindCurrent();
  renderFindCount(false);
  revealFind(findCurrentEl, true);
};

findInput.addEventListener("input", () => {
  findJumpPending = true;
  applyFilter();
});
findInput.addEventListener("keydown", (ev) => {
  if (ev.isComposing) return;
  if (ev.key === "Enter") {
    ev.preventDefault();
    gotoFind(ev.shiftKey ? 1 : -1);
  } else if (ev.metaKey || ev.ctrlKey || ev.altKey || ev.shiftKey) {
    return;
  } else if (ev.key === "ArrowUp") {
    ev.preventDefault();
    gotoFind(-1);
  } else if (ev.key === "ArrowDown") {
    ev.preventDefault();
    gotoFind(1);
  } else if (ev.key === "Escape" && findInput.value) {
    ev.preventDefault();
    findInput.value = "";
    findInput.dispatchEvent(new Event("input", { bubbles: true }));
  }
});
findPrev.addEventListener("click", () => gotoFind(-1));
findNext.addEventListener("click", () => gotoFind(1));
findClear.addEventListener("click", () => {
  findInput.value = "";
  findInput.dispatchEvent(new Event("input", { bubbles: true }));
  findInput.focus();
});
