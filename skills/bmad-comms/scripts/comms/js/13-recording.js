let whisperSettings = {
  hasKey: false,
  pasteIntoChat: true,
  copyToClipboard: true,
  hotkeys: { record: "Control+R", pause: "Control+P" },
  neuralVoice: true,
  ttsVoice: "en-US-AvaMultilingualNeural",
  ttsRate: 0,
};
let mediaStream = null;
let mediaRecorder = null;
let recordChunks = [];
let recordState = "idle";
let recordElapsedMs = 0;
let recordStartedAt = 0;
let recordTimerId = null;
let audioCtx = null;

const formatRecordTime = (ms) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const mm = String(Math.floor(total / 60)).padStart(2, "0");
  const ss = String(total % 60).padStart(2, "0");
  return `${mm}:${ss}`;
};

const currentRecordElapsed = () => (
  recordState === "recording" ? recordElapsedMs + (Date.now() - recordStartedAt) : recordElapsedMs
);

const renderRecordTimer = () => {
  recordTimer.textContent = formatRecordTime(currentRecordElapsed());
};

const startRecordTimer = () => {
  recordStartedAt = Date.now();
  renderRecordTimer();
  if (recordTimerId) clearInterval(recordTimerId);
  recordTimerId = setInterval(renderRecordTimer, 250);
};

const pauseRecordTimer = () => {
  if (recordState === "recording") recordElapsedMs += Date.now() - recordStartedAt;
  if (recordTimerId) {
    clearInterval(recordTimerId);
    recordTimerId = null;
  }
  renderRecordTimer();
};

const resetRecordTimer = () => {
  recordElapsedMs = 0;
  recordStartedAt = 0;
  if (recordTimerId) {
    clearInterval(recordTimerId);
    recordTimerId = null;
  }
  recordTimer.textContent = "00:00";
};

const playCue = (kind) => {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audioCtx = audioCtx || new Ctx();
    if (audioCtx.state === "suspended") void audioCtx.resume();
    const now = audioCtx.currentTime;
    const tones = {
      start: [{ f: 932, t: 0, d: 0.06, type: "sine" }, { f: 1244, t: 0.07, d: 0.08, type: "sine" }],
      stop: [{ f: 698, t: 0, d: 0.07, type: "triangle" }, { f: 523, t: 0.08, d: 0.1, type: "triangle" }],
      paste: [{ f: 1046, t: 0, d: 0.05, type: "sine" }, { f: 1568, t: 0.055, d: 0.11, type: "sine" }],
      cancel: [{ f: 415, t: 0, d: 0.08, type: "square" }, { f: 277, t: 0.09, d: 0.12, type: "square" }],
    }[kind] || [];
    for (const tone of tones) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = tone.type;
      osc.frequency.value = tone.f;
      gain.gain.setValueAtTime(0.0001, now + tone.t);
      gain.gain.exponentialRampToValueAtTime(kind === "cancel" ? 0.07 : 0.11, now + tone.t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + tone.t + tone.d);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + tone.t);
      osc.stop(now + tone.t + tone.d + 0.02);
    }
  } catch {}
};

const setSettingsOpen = (open) => {
  if (open) setPanelActive("settings", true);
  else if (panelState.active.includes("settings") && panelActiveList().length > 1) setPanelActive("settings", false);
};

const hotkeyMatches = (ev, spec) => {
  const parts = String(spec || "").split("+").map((part) => part.trim()).filter(Boolean);
  if (!parts.length) return false;
  const key = parts[parts.length - 1].toLowerCase();
  const needCtrl = parts.some((part) => /^(control|ctrl)$/i.test(part));
  const needMeta = parts.some((part) => /^(meta|cmd|command)$/i.test(part));
  const needAlt = parts.some((part) => /^(alt|option)$/i.test(part));
  const needShift = parts.some((part) => /^shift$/i.test(part));
  if (Boolean(ev.ctrlKey) !== needCtrl) return false;
  if (Boolean(ev.metaKey) !== needMeta) return false;
  if (Boolean(ev.altKey) !== needAlt) return false;
  if (Boolean(ev.shiftKey) !== needShift) return false;
  return ev.key.toLowerCase() === key;
};

const updateRecordTooltips = () => {
  const record = whisperSettings.hotkeys.record || "Control+R";
  const pause = whisperSettings.hotkeys.pause || "Control+P";
  const tip = (id, text) => {
    const el = $(id);
    if (el) el.title = text;
  };
  tip("recordBtn", `Start recording (${record})`);
  tip("stopRecordBtn", `Stop recording (${record})`);
  tip("pauseRecordBtn", `Pause recording (${pause})`);
  tip("playRecordBtn", `Resume recording (${pause})`);
  tip("cancelRecordBtn", "Cancel and discard this recording (Esc)");
};

const loadWhisperSettings = async () => {
  try {
    const data = await getJson("/api/whisper-settings");
    whisperSettings = { ...whisperSettings, ...data, hotkeys: { ...whisperSettings.hotkeys, ...(data.hotkeys || {}) } };
    $("pasteTranscript").checked = whisperSettings.pasteIntoChat !== false;
    $("copyTranscript").checked = whisperSettings.copyToClipboard !== false;
    $("neuralVoice").checked = whisperSettings.neuralVoice !== false;
    $("ttsVoice").value = whisperSettings.ttsVoice || "en-US-AvaMultilingualNeural";
    $("ttsSpeed").value = String(whisperSettings.ttsRate || 0);
    $("ttsHint").hidden = whisperSettings.neuralInstalled !== false;
    $("hotkeyRecord").value = whisperSettings.hotkeys.record || "Control+R";
    $("hotkeyPause").value = whisperSettings.hotkeys.pause || "Control+P";
    $("whisperApiKey").placeholder = whisperSettings.hasKey ? "saved on this machine" : "sk-...";
  } catch {}
  updateRecordTooltips();
};

const setRecordUi = () => {
  const recording = recordState === "recording";
  const paused = recordState === "paused";
  const active = recording || paused;
  const busy = recordState === "transcribing";
  recordCard.classList.toggle("recording", recording);
  recordCard.classList.toggle("paused", paused);
  recordCard.classList.toggle("transcribing", busy);
  recordBtn.hidden = active || busy;
  recordBtn.disabled = busy;
  // BC-046: show that the transcribe request is in flight.
  transcribeStatus.hidden = !busy;
  recordCard.setAttribute("aria-busy", busy ? "true" : "false");
  recordBtn.classList.toggle("blink", recording);
  stopRecordBtn.hidden = !active;
  stopRecordBtn.disabled = busy;
  playRecordBtn.hidden = !paused;
  pauseRecordBtn.hidden = !recording;
  cancelRecordBtn.hidden = !active;
  recordTimer.hidden = !active;
  renderRecordTimer();
};

const stopTracks = () => {
  if (mediaStream) mediaStream.getTracks().forEach((track) => track.stop());
  mediaStream = null;
};

const cancelRecording = () => {
  const wasActive = recordState === "recording" || recordState === "paused";
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    mediaRecorder.onstop = null;
    try { mediaRecorder.stop(); } catch {}
  }
  mediaRecorder = null;
  recordChunks = [];
  recordState = "idle";
  stopTracks();
  resetRecordTimer();
  setRecordUi();
  if (wasActive) playCue("cancel");
};

const blobToBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => {
    const result = String(reader.result || "");
    resolve(result.includes(",") ? result.split(",", 2)[1] : result);
  };
  reader.onerror = () => reject(reader.error || new Error("read failed"));
  reader.readAsDataURL(blob);
});

// BC-049: put the transcript where the caret is (or over the selection),
// not at the end. The textarea keeps its selection while the record button
// has focus, so this is still the spot the user left the cursor. Adds a space
// only where the transcript would touch a word; blank lines stay as they are.
const insertAtCursor = (text) => {
  const value = input.value;
  const start = Math.min(input.selectionStart ?? value.length, value.length);
  const end = Math.max(start, Math.min(input.selectionEnd ?? start, value.length));
  const before = value.slice(0, start);
  const after = value.slice(end);
  const lead = before && !/\s$/.test(before) ? " " : "";
  const trail = after && !/^\s/.test(after) ? " " : "";
  const inserted = `${lead}${text}${trail}`;
  input.value = before + inserted + after;
  const caret = before.length + lead.length + text.length;
  input.focus();
  input.setSelectionRange(caret, caret);
  // #87: setting .value fires no input event; without one the phone box
  // stays one line high and the draft is not saved until the next keystroke.
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

// #107: one transcribe request. Returns the text; throws with a plain reason
// when the request fails or the transcript is empty.
const requestTranscript = async (blob) => {
  const data = await blobToBase64(blob);
  const res = await fetch(API_BASE + "/api/transcribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mime: blob.type || "audio/webm", data }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.error || `HTTP ${res.status}`);
  const text = String(payload.text || "").trim();
  if (!text) throw new Error("empty transcript");
  return { text, transcript: payload.transcript };
};

const failureReason = (err) => (
  err instanceof TypeError ? "could not reach the chat server" : String((err && err.message) || err)
);

// Put a finished transcript where the user wants it. A clipboard problem must
// not count as a failed transcription (the audio is only kept on failure).
const deliverTranscript = async ({ text, transcript }) => {
  if (transcript) rememberTranscript(transcript);
  if (whisperSettings.pasteIntoChat !== false) {
    insertAtCursor(text);
    playCue("paste");
  }
  if (whisperSettings.copyToClipboard !== false && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      errorText.textContent = "Transcript ready, but copying it to the clipboard failed.";
    }
  }
};

const finishRecording = async () => {
  if (!mediaRecorder) return;
  const recorder = mediaRecorder;
  const durationMs = currentRecordElapsed();
  const blob = await new Promise((resolve) => {
    recorder.onstop = () => resolve(new Blob(recordChunks, { type: recorder.mimeType || "audio/webm" }));
    if (recorder.state !== "inactive") recorder.stop();
    else resolve(new Blob(recordChunks, { type: recorder.mimeType || "audio/webm" }));
  });
  mediaRecorder = null;
  recordChunks = [];
  pauseRecordTimer();
  recordState = "transcribing";
  stopTracks();
  setRecordUi();
  playCue("stop");
  if (!blob.size) {
    recordState = "idle";
    resetRecordTimer();
    setRecordUi();
    errorText.textContent = "No audio captured.";
    return;
  }
  recordBtn.title = "Transcribing";
  try {
    await deliverTranscript(await requestTranscript(blob));
  } catch (err) {
    const reason = failureReason(err);
    // #107: keep the audio only when transcription fails.
    const kept = await keepFailedRecording(blob, durationMs, reason);
    errorText.textContent = `Transcription failed: ${reason}.` + (kept ? " Your recording was kept: Retry or Download it below." : "");
  } finally {
    recordState = "idle";
    recordBtn.title = "Start recording";
    resetRecordTimer();
    setRecordUi();
  }
};

const startRecording = async () => {
  if (recordState !== "idle") return;
  errorText.textContent = "";
  if (!whisperSettings.hasKey) {
    setSettingsOpen(true);
    errorText.textContent = "Enter an OpenAI API key in Recording settings before recording.";
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    // Browsers give pages the microphone only over https (or on this Mac).
    errorText.textContent = window.isSecureContext
      ? "This browser does not allow recording here."
      : "Recording needs an https link, and this one is http. Use your keyboard's dictation mic for now, or ask the sys-admin to turn on https for this chat.";
    return;
  }
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recordChunks = [];
    mediaRecorder = new MediaRecorder(mediaStream);
    mediaRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size) recordChunks.push(ev.data);
    };
    mediaRecorder.start();
    recordState = "recording";
    resetRecordTimer();
    startRecordTimer();
    setRecordUi();
    playCue("start");
  } catch (err) {
    stopTracks();
    errorText.textContent = `Microphone failed: ${err.message}`;
  }
};

const togglePauseRecording = () => {
  if (!mediaRecorder) return;
  if (recordState === "recording") {
    mediaRecorder.pause();
    pauseRecordTimer();
    recordState = "paused";
  } else if (recordState === "paused") {
    mediaRecorder.resume();
    recordState = "recording";
    startRecordTimer();
  }
  setRecordUi();
};

recordBtn.addEventListener("click", () => {
  if (recordState === "idle") startRecording();
});
playRecordBtn.addEventListener("click", () => {
  if (recordState === "paused") togglePauseRecording();
});
pauseRecordBtn.addEventListener("click", () => {
  if (recordState === "recording") togglePauseRecording();
});
stopRecordBtn.addEventListener("click", () => finishRecording());
cancelRecordBtn.addEventListener("click", () => cancelRecording());
// BC-052: the paste/copy checkboxes apply and save the moment they change.
// Before, they only took effect after "Save settings", so unticking
// "Copy transcript to the clipboard" and closing the panel still copied.
const saveTranscriptToggles = async () => {
  whisperSettings.pasteIntoChat = $("pasteTranscript").checked;
  whisperSettings.copyToClipboard = $("copyTranscript").checked;
  try {
    const res = await fetch(API_BASE + "/api/whisper-settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pasteIntoChat: whisperSettings.pasteIntoChat,
        copyToClipboard: whisperSettings.copyToClipboard,
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    $("settingsHint").textContent = "Saved.";
  } catch (err) {
    errorText.textContent = `Settings failed: ${err.message}`;
  }
};
// #131: the Read aloud settings also apply and save as soon as they change.
const saveReadAloudSettings = async () => {
  const voice = $("ttsVoice").value.trim() || "en-US-AvaMultilingualNeural";
  try {
    const res = await fetch(API_BASE + "/api/whisper-settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ neuralVoice: $("neuralVoice").checked, ttsVoice: voice, ttsRate: Number($("ttsSpeed").value) || 0 }),
    });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.error || `HTTP ${res.status}`);
    whisperSettings = { ...whisperSettings, neuralVoice: payload.neuralVoice, ttsVoice: payload.ttsVoice, ttsRate: payload.ttsRate };
    neuralFailedAt = 0;   // try the neural voice again after a change
    $("settingsHint").textContent = "Saved.";
  } catch (err) {
    errorText.textContent = `Settings failed: ${err.message}`;
  }
};
["neuralVoice", "ttsVoice", "ttsSpeed"].forEach((id) => $(id).addEventListener("change", saveReadAloudSettings));
$("pasteTranscript").addEventListener("change", saveTranscriptToggles);
$("copyTranscript").addEventListener("change", saveTranscriptToggles);

$("saveSettingsBtn").addEventListener("click", async () => {
  const body = {
    pasteIntoChat: $("pasteTranscript").checked,
    copyToClipboard: $("copyTranscript").checked,
    hotkeys: {
      record: $("hotkeyRecord").value.trim() || "Control+R",
      pause: $("hotkeyPause").value.trim() || "Control+P",
    },
  };
  const key = $("whisperApiKey").value.trim();
  if (key) body.apiKey = key;
  try {
    const res = await fetch(API_BASE + "/api/whisper-settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.error || `HTTP ${res.status}`);
    $("whisperApiKey").value = "";
    await loadWhisperSettings();
    $("settingsHint").textContent = "Settings saved on this machine.";
  } catch (err) {
    errorText.textContent = `Settings failed: ${err.message}`;
  }
});

document.addEventListener("keydown", (ev) => {
  if (ev.target && ev.target.closest && ev.target.closest(".panel-terminal")) return;
  if (ev.key === "Escape" && (recordState === "recording" || recordState === "paused")) {
    ev.preventDefault();
    cancelRecording();
    return;
  }
  if (hotkeyMatches(ev, whisperSettings.hotkeys.record)) {
    ev.preventDefault();
    if (recordState === "idle") startRecording();
    else if (recordState === "recording" || recordState === "paused") finishRecording();
    return;
  }
  if (hotkeyMatches(ev, whisperSettings.hotkeys.pause) && (recordState === "recording" || recordState === "paused")) {
    ev.preventDefault();
    togglePauseRecording();
  }
});

setRecordUi();
loadWhisperSettings();

