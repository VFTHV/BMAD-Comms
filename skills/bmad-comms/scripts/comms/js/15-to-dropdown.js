// Compact multi-select "To" dropdown (BC-013): a trigger showing selected
// recipients inline plus a checkbox popover. `toSelect` stays as hidden state.
toTrigger.addEventListener("click", () => setToPopoverOpen(!toPopoverOpen));

toTrigger.addEventListener("keydown", (ev) => {
  if (ev.metaKey || ev.ctrlKey || ev.altKey || ev.shiftKey) return;
  if (ev.key === "ArrowDown" && !toPopoverOpen) {
    ev.preventDefault();
    setToPopoverOpen(true);
    const first = toPopover.querySelector('input[type="checkbox"]');
    if (first) first.focus();
  } else if (ev.key === "Escape" && toPopoverOpen) {
    ev.preventDefault();
    setToPopoverOpen(false);
  }
});

toPopover.addEventListener("change", (ev) => {
  const box = ev.target.closest('input[type="checkbox"]');
  if (!box) return;
  const value = box.value;
  const current = selectedToValues();
  if (value === "all") {
    // "all agents" is exclusive and cannot be unchecked to an empty selection.
    setToSelection(["all"]);
    return;
  }
  let next;
  if (current.length === 1 && current[0] === "all") {
    next = box.checked ? [value] : ["all"];
  } else if (box.checked) {
    next = current.filter((v) => v !== "all");
    if (!next.includes(value)) next.push(value);
  } else {
    next = current.filter((v) => v !== value);
  }
  setToSelection(next.length ? next : ["all"]);
});

document.addEventListener("click", (ev) => {
  if (!toPopoverOpen) return;
  if (ev.target.closest("#toMultiselect")) return;
  setToPopoverOpen(false);
});

document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && toPopoverOpen) {
    ev.preventDefault();
    setToPopoverOpen(false);
    toTrigger.focus();
  }
});

