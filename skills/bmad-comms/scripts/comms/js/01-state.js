const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;
const MAX_PENDING_ATTACHMENTS = 5;
// Attachment mime -> { ext, kind }. Mirrors ATTACHMENT_MIMES in bridge.py.
const ATTACHMENT_MIMES = {
  "image/png": { ext: ".png", kind: "image" },
  "image/jpeg": { ext: ".jpg", kind: "image" },
  "image/gif": { ext: ".gif", kind: "image" },
  "image/webp": { ext: ".webp", kind: "image" },
  "image/bmp": { ext: ".bmp", kind: "image" },
  "image/avif": { ext: ".avif", kind: "image" },
  "image/tiff": { ext: ".tiff", kind: "image" },
  "image/heic": { ext: ".heic", kind: "image" },
  "application/pdf": { ext: ".pdf", kind: "pdf" },
  "text/plain": { ext: ".txt", kind: "text" },
  "text/markdown": { ext: ".md", kind: "text" },
  "text/csv": { ext: ".csv", kind: "text" },
  "application/json": { ext: ".json", kind: "text" },
};
const ATTACHMENT_MIME_ALIASES = {
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
  "image/x-png": "image/png",
  "image/x-bmp": "image/bmp",
  "image/x-ms-bmp": "image/bmp",
  "image/x-windows-bmp": "image/bmp",
  "image/tif": "image/tiff",
  "image/x-tiff": "image/tiff",
  "application/x-pdf": "application/pdf",
  "text/x-markdown": "text/markdown",
  "application/csv": "text/csv",
  "text/x-csv": "text/csv",
  "text/comma-separated-values": "text/csv",
  "application/vnd.ms-excel": "text/csv",
  "text/json": "application/json",
  "application/x-json": "application/json",
};
const ATTACHMENT_EXT_MIMES = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp", ".bmp": "image/bmp", ".avif": "image/avif",
  ".tiff": "image/tiff", ".tif": "image/tiff", ".heic": "image/heic",
  ".pdf": "application/pdf", ".txt": "text/plain", ".text": "text/plain", ".log": "text/plain",
  ".md": "text/markdown", ".markdown": "text/markdown", ".csv": "text/csv", ".tsv": "text/csv",
  ".json": "application/json",
};
// Images every browser can show inline; other image kinds (heic, tiff) show as
// a file chip that opens in a new tab.
const PREVIEWABLE_IMAGE_MIMES = new Set([
  "image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp", "image/avif",
]);
const ATTACHMENT_TYPE_HINT =
  "images (png, jpeg, gif, webp, bmp, avif, tiff, heic), PDF, or text (txt, md, csv, json)";
const normalizeAttachmentMime = (mime, name = "") => {
  let value = String(mime || "").split(";")[0].trim().toLowerCase();
  value = ATTACHMENT_MIME_ALIASES[value] || value;
  if (ATTACHMENT_MIMES[value]) return value;
  const match = /\.([A-Za-z0-9]+)$/.exec(String(name || ""));
  const ext = match ? `.${match[1].toLowerCase()}` : "";
  return ATTACHMENT_EXT_MIMES[ext] || "";
};
const attachmentKind = (mime) => (ATTACHMENT_MIMES[mime] ? ATTACHMENT_MIMES[mime].kind : "file");
const isPreviewableImage = (mime) => PREVIEWABLE_IMAGE_MIMES.has(mime);
const attachmentBadge = (mime) => {
  const entry = ATTACHMENT_MIMES[mime];
  if (!entry) return "FILE";
  if (entry.kind === "pdf") return "PDF";
  return entry.ext.slice(1).toUpperCase();
};
const formatAttachmentSize = (bytes) => {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
};
// Light-theme hex values assigned by bridge.py (AGENT_PALETTE); mapped to
// theme-aware CSS vars --agent-c0..c11.
const AGENT_PALETTE = [
  "#1d4ed8", "#15803d", "#7e22ce", "#c2410c", "#be185d", "#0f766e",
  "#b91c1c", "#4338ca", "#a16207", "#0e7490", "#4d7c0f", "#a21caf",
];
let agentColors = {};
let lastSeq = 0;
let knownAgents = [];
let initialLoad = true;
let hadError = false;
let lastToOptionsHtml = "";
let pendingToOptions = null;
let toPopoverOpen = false;
let lastToSelection = ["all"];
let dragDepth = 0;
let lastAgentsSig = "";
let pollInFlight = false;
const selectedParticipants = new Set();
const pendingAttachments = [];
let pendingSeq = 0;

