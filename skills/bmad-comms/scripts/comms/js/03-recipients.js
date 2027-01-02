// BC-065: recipients saved before a reload, applied once the options load.
let restoredTo = null;

const selectedToValues = () =>
  Array.from(toSelect.selectedOptions).map((option) => option.value);

const renderToPopover = () => {
  const selected = new Set(selectedToValues());
  toPopover.innerHTML = Array.from(toSelect.options).map((option) => {
    const value = option.value;
    return `<label class="to-option" title="${esc(option.textContent)}">
      <input type="checkbox" value="${esc(value)}" ${selected.has(value) ? "checked" : ""}>
      <span>${esc(option.textContent)}</span>
    </label>`;
  }).join("");
  const label = selected.has("all")
    ? "all agents"
    : Array.from(selected)
        .map((value) => {
          const option = Array.from(toSelect.options).find((opt) => opt.value === value);
          return option ? option.textContent : value;
        })
        .join(", ");
  toTriggerLabel.textContent = label || "all agents";
  toTrigger.title = `Recipients: ${label || "all agents"} (Cmd/Ctrl+Shift+←/→ cycles one at a time)`;
};

const setToSelection = (values, { syncUi = true } = {}) => {
  const active = document.activeElement;
  const keepFocus = Boolean(syncUi && toPopoverOpen && active && toPopover.contains(active));
  const focusValue = keepFocus ? active.value : null;
  const wanted = new Set(values);
  Array.from(toSelect.options).forEach((option) => {
    option.selected = wanted.has(option.value);
  });
  lastToSelection = selectedToValues();
  if (!lastToSelection.length) {
    Array.from(toSelect.options).forEach((option) => {
      if (option.value === "all") option.selected = true;
    });
    lastToSelection = ["all"];
  }
  if (window.saveComposerState) window.saveComposerState();
  if (syncUi) {
    renderToPopover();
    placeToPopover();
    if (keepFocus) {
      const again = Array.from(toPopover.querySelectorAll('input[type="checkbox"]'))
        .find((el) => el.value === focusValue);
      if (again) again.focus();
    }
  }
};

const applyToOptions = (html, roles) => {
  const current = restoredTo && restoredTo.length ? restoredTo : selectedToValues();
  restoredTo = null;
  toSelect.innerHTML = html;
  const valid = current.filter((value) => value === "all" || roles.includes(value));
  setToSelection(valid.length ? valid : ["all"], { syncUi: false });
  lastToOptionsHtml = html;
  pendingToOptions = null;
  renderToPopover();
  placeToPopover();
};

const placeToPopover = () => {
  if (!toPopoverOpen) return;
  const rect = toTrigger.getBoundingClientRect();
  const width = toPopover.offsetWidth || 220;
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  toPopover.style.left = `${Math.round(left)}px`;
  toPopover.style.top = "auto";
  toPopover.style.bottom = `${Math.round(window.innerHeight - rect.top + 4)}px`;
};

const setToPopoverOpen = (open) => {
  toPopoverOpen = Boolean(open);
  toPopover.hidden = !toPopoverOpen;
  toTrigger.setAttribute("aria-expanded", toPopoverOpen ? "true" : "false");
  if (toPopoverOpen) {
    renderToPopover();
    placeToPopover();
  } else if (pendingToOptions) {
    applyToOptions(pendingToOptions.html, pendingToOptions.roles);
  }
};

const selectedToPayload = () => {
  const values = selectedToValues();
  if (!values.length) return ["all"];
  if (values.includes("all") && values.length > 1) {
    return values.filter((value) => value !== "all");
  }
  return values;
};


// Cmd/Ctrl+Shift+ArrowRight / ArrowLeft cycles the recipient one at a time
// (all agents, then each participant, wrapping) as a single selection, so the
// recipient can be changed without opening the dropdown.
const cycleRecipient = (step) => {
  const options = Array.from(toSelect.options);
  if (!options.length) return;
  const selected = selectedToValues();
  const roleIndices = selected
    .filter((value) => value !== "all")
    .map((value) => options.findIndex((option) => option.value === value))
    .filter((index) => index >= 0);
  let index;
  if (selected.includes("all") || !roleIndices.length) {
    index = options.findIndex((option) => option.value === "all");
  } else {
    index = step > 0 ? Math.max(...roleIndices) : Math.min(...roleIndices);
  }
  if (index < 0) index = 0;
  const next = options[(index + step + options.length) % options.length];
  if (next) setToSelection([next.value]);
};

document.addEventListener("keydown", (ev) => {
  if (!(ev.metaKey || ev.ctrlKey) || ev.altKey || !ev.shiftKey) return;
  if (ev.key !== "ArrowRight" && ev.key !== "ArrowLeft") return;
  const target = ev.target;
  if (
    target && target !== input && target.closest &&
    target.closest("input, textarea, select, [contenteditable='true'], .panel-terminal")
  ) return;
  ev.preventDefault();
  cycleRecipient(ev.key === "ArrowRight" ? 1 : -1);
});
