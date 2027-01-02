sidebar.addEventListener("click", (ev) => {
  if (ev.target.closest(".agent") || ev.target.closest("button")) return;
  if (!selectedParticipants.size) return;
  selectedParticipants.clear();
  applyFilter();
});

messagesEl.addEventListener("click", (ev) => {
  const link = ev.target.closest("a.att-open");
  if (!link) return;
  ev.preventDefault();
  const full = link.dataset.full || link.getAttribute("href");
  if (!full) return;
  lightboxImg.src = full;
  lightbox.hidden = false;
});

lightbox.addEventListener("click", () => {
  lightbox.hidden = true;
  lightboxImg.removeAttribute("src");
});

document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && !lightbox.hidden) {
    lightbox.hidden = true;
    lightboxImg.removeAttribute("src");
  }
});

attachButton.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  addAttachmentFiles(fileInput.files);
  fileInput.value = "";
});

pendingEl.addEventListener("click", (ev) => {
  const button = ev.target.closest(".remove-pending");
  if (!button) return;
  const index = pendingAttachments.findIndex((item) => item.id === button.dataset.id);
  if (index < 0) return;
  if (pendingAttachments[index].previewUrl) URL.revokeObjectURL(pendingAttachments[index].previewUrl);
  pendingAttachments.splice(index, 1);
  renderPendingAttachments();
});

// Clipboard files anywhere on the page (screenshots, copied images, files).
document.addEventListener("paste", (ev) => {
  const items = ev.clipboardData?.items;
  if (!items) return;
  const files = [];
  for (const item of items) {
    if (item.kind === "file") {
      const file = item.getAsFile();
      if (file && normalizeAttachmentMime(file.type, file.name)) files.push(file);
    }
  }
  if (files.length) {
    ev.preventDefault();
    errorText.textContent = "";
    addAttachmentFiles(files);
  }
});

const isFileDrag = (ev) => {
  const types = Array.from(ev.dataTransfer?.types || []);
  return types.includes("Files") || types.includes("text/uri-list");
};

const showDropOverlay = () => {
  dropOverlay.hidden = false;
  composer.classList.add("drag-over");
};

const hideDropOverlay = () => {
  dragDepth = 0;
  dropOverlay.hidden = true;
  composer.classList.remove("drag-over");
};

// Drag-and-drop files anywhere over the page (Finder/Explorer/screenshot
// tools/Cursor). Supported images, PDFs and text files attach; other files
// dropped from an IDE fall back to path text.
document.addEventListener("dragenter", (ev) => {
  if (!isFileDrag(ev)) return;
  dragDepth += 1;
  showDropOverlay();
});

document.addEventListener("dragover", (ev) => {
  if (!isFileDrag(ev)) return;
  ev.preventDefault();
  ev.dataTransfer.dropEffect = "copy";
  showDropOverlay();
});

document.addEventListener("dragleave", (ev) => {
  if (ev.relatedTarget === null) {
    hideDropOverlay();
    return;
  }
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) hideDropOverlay();
});

document.addEventListener("drop", (ev) => {
  if (!ev.dataTransfer || !isFileDrag(ev)) return;
  ev.preventDefault();
  hideDropOverlay();
  errorText.textContent = "";
  const files = Array.from(ev.dataTransfer.files || []);
  const attachFiles = files.filter((file) => normalizeAttachmentMime(file.type, file.name));
  const otherFiles = files.filter((file) => !normalizeAttachmentMime(file.type, file.name));
  if (attachFiles.length) addAttachmentFiles(attachFiles);
  const paths = files.length
    ? otherFiles.map((file) => file.path).filter(Boolean)
    : extractDroppedPaths(ev.dataTransfer);
  if (!attachFiles.length && !paths.length) {
    // Dragging an image/URL from a browser yields an http(s) uri-list entry, not a File.
    const text = (ev.dataTransfer.getData("text/uri-list") || ev.dataTransfer.getData("text/plain") || "").trim();
    const urlLine = text.split(/\r?\n/).map((line) => line.trim()).find((line) => /^https?:\/\//i.test(line));
    if (urlLine) {
      appendPathsToInput([urlLine]);
      return;
    }
    errorText.textContent = `Nothing to attach: drop ${ATTACHMENT_TYPE_HINT}, or drop files from the IDE to insert their paths.`;
    return;
  }
  if (paths.length) appendPathsToInput(paths);
});

