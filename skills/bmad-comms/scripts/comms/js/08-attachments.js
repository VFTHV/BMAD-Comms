const renderPendingAttachments = () => {
  if (!pendingAttachments.length) {
    pendingEl.hidden = true;
    pendingEl.innerHTML = "";
    return;
  }
  pendingEl.hidden = false;
  pendingEl.innerHTML = pendingAttachments.map((item) => `<div class="pending-item pending-${esc(item.kind)}" data-id="${esc(item.id)}">
    ${item.previewUrl
      ? `<img src="${esc(item.previewUrl)}" alt="${esc(item.name)}">`
      : `<span class="pending-badge">${esc(item.badge)}</span>`}
    <span class="pending-name" title="${esc(item.name)}">${esc(item.name)}</span>
    <button type="button" class="remove-pending" data-id="${esc(item.id)}" title="Remove attachment" aria-label="Remove ${esc(item.name)}">×</button>
  </div>`).join("");
};

const addAttachmentFiles = (files) => {
  for (const file of Array.from(files || [])) {
    if (!file) continue;
    const mime = normalizeAttachmentMime(file.type, file.name);
    if (!mime) {
      errorText.textContent = `Unsupported file type for ${file.name || "file"} (use ${ATTACHMENT_TYPE_HINT})`;
      continue;
    }
    if (pendingAttachments.length >= MAX_PENDING_ATTACHMENTS) {
      errorText.textContent = `At most ${MAX_PENDING_ATTACHMENTS} files per message`;
      break;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      errorText.textContent = `${file.name || "File"} exceeds the ${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB limit`;
      continue;
    }
    const kind = attachmentKind(mime);
    const name = file.name || (kind === "image"
      ? `screenshot-${Date.now()}${ATTACHMENT_MIMES[mime].ext}`
      : `attachment${ATTACHMENT_MIMES[mime].ext}`);
    pendingAttachments.push({
      id: `p${++pendingSeq}`,
      file,
      name,
      mime,
      kind,
      badge: attachmentBadge(mime),
      previewUrl: isPreviewableImage(mime) ? URL.createObjectURL(file) : null,
    });
  }
  renderPendingAttachments();
};

const readFileAsDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ""));
  reader.onerror = () => reject(new Error("Could not read file"));
  reader.readAsDataURL(file);
});

async function uploadPendingAttachments() {
  const uploaded = [];
  for (const item of pendingAttachments) {
    const data = await readFileAsDataUrl(item.file);
    const res = await fetch(API_BASE + "/api/attach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: item.name, mime: item.mime, data }),
    });
    const response = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(response.error || `Attachment upload failed (HTTP ${res.status})`);
    uploaded.push(response);
  }
  return uploaded;
}

const fileUriToPath = (uri) => {
  try {
    const parsed = new URL(uri);
    if (parsed.protocol !== "file:") return null;
    let path = decodeURIComponent(parsed.pathname);
    if (/^\/[A-Za-z]:\//.test(path)) path = path.slice(1).replace(/\//g, "\\");
    return path;
  } catch {
    return null;
  }
};

const extractDroppedPaths = (dataTransfer) => {
  const paths = [];
  const uriList = dataTransfer?.getData("text/uri-list") || "";
  for (const line of uriList.split(/\r?\n/)) {
    const uri = line.trim();
    if (!uri || uri.startsWith("#")) continue;
    if (uri.startsWith("file://")) {
      const path = fileUriToPath(uri);
      if (path) paths.push(path);
    } else if (uri.startsWith("/") || /^[A-Za-z]:[\\/]/.test(uri)) {
      paths.push(uri);
    }
  }
  if (!paths.length) {
    const text = dataTransfer?.getData("text/plain") || "";
    for (const line of text.split(/\r?\n/)) {
      const value = line.trim();
      if (!value) continue;
      if (value.startsWith("file://")) {
        const path = fileUriToPath(value);
        if (path) paths.push(path);
      } else if (value.startsWith("/") || value.startsWith("~/") || /^[A-Za-z]:[\\/]/.test(value)) {
        paths.push(value);
      }
    }
  }
  return paths;
};

const appendPathsToInput = (paths) => {
  if (!paths.length) return;
  const existing = input.value.replace(/\s+$/, "");
  const addition = paths.join("\n");
  input.value = existing ? `${existing}\n${addition}` : addition;
  input.focus();
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

