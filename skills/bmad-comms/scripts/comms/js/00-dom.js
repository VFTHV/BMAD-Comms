const DEFAULT_PORT = "__DEFAULT_PORT__";
// BC-083: over http the API sits next to this page, so the page works both
// at its chat server's root and under the hub's /c/<folder>/. A page opened
// as a file calls its chat server directly.
const PAGE_DIR = location.protocol === "file:" ? "" : new URL(".", location.href).pathname.replace(/\/$/, "");
const API_BASE = location.protocol === "file:" ? `http://127.0.0.1:${DEFAULT_PORT}` : PAGE_DIR;
const hubMatch = /^(.*)\/c\/([^/]+)$/.exec(PAGE_DIR);
// Under the hub: the hub's own path ("" at the root) and this chat's folder id.
const HUB_BASE = hubMatch ? hubMatch[1] : null;
const HUB_CHAT_ID = hubMatch ? (() => { try { return decodeURIComponent(hubMatch[2]); } catch { return hubMatch[2]; } })() : "";
const $ = (id) => document.getElementById(id);
const sidebar = $("sidebar");
const messagesEl = $("messages");
const agentsEl = $("agents");
const clearFilterButton = $("clearFilterButton");
const filterPill = $("filterPill");
const toMeToggle = $("toMeToggle");
const toMeCount = $("toMeCount");
const toSelect = $("toSelect");
const toTrigger = $("toTrigger");
const toTriggerLabel = $("toTriggerLabel");
const toPopover = $("toPopover");
const dropOverlay = $("dropOverlay");
const statusSelect = $("statusSelect");
const input = $("messageInput");
const composer = $("composer");
const sendButton = $("sendButton");
const attachButton = $("attachButton");
const fileInput = $("fileInput");
const pendingEl = $("pendingAttachments");
const lightbox = $("lightbox");
const lightboxImg = $("lightboxImg");
const errorText = $("errorText");
const findInput = $("findInput");
const jumpLatest = $("jumpLatest");
const recordCard = $("recordCard");
const recordBtn = $("recordBtn");
const settingsButton = $("settingsButton");
const settingsPanel = $("settingsPanel");
const recordTimer = $("recordTimer");
const transcribeStatus = $("transcribeStatus");
const pauseRecordBtn = $("pauseRecordBtn");
const playRecordBtn = $("playRecordBtn");
const stopRecordBtn = $("stopRecordBtn");
const cancelRecordBtn = $("cancelRecordBtn");
const sidebarHandle = $("sidebarHandle");
const composerHandle = $("composerHandle");
const bottomPanel = $("bottomPanel");
const chatSection = document.querySelector("section.chat");
const connDot = $("connDot");
const connLabel = $("connLabel");
const bridgePath = $("bridgePath");

