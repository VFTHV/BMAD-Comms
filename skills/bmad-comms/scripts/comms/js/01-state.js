const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const MAX_PENDING_ATTACHMENTS = 5;
const ALLOWED_IMAGE_MIMES = new Set([
  "image/png", "image/jpeg", "image/jpg", "image/gif", "image/webp",
]);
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

