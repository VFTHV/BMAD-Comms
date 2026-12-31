// #109, #127, #131: Read aloud, with Pause / Play and Stop. The text is cut at sentence
// ends into short pieces. Neural voice (the default): the chat server turns each piece
// into audio (edge-tts, POST /api/tts), the next pieces are fetched ahead while one
// plays, and they play one after another on one Audio element, so speech starts after
// the first short piece. If the neural voice is off, not installed or fails, the rest is
// read with the device's own voice (speechSynthesis). Secrets are never read out
// (messageText says "hidden").
const SPEECH_PIECE_CHARS = 300;     // device voice
const NEURAL_PIECE_CHARS = 220;     // neural voice: one request per piece
const NEURAL_FIRST_CHARS = 140;     // the first piece is short, so speech starts fast
const NEURAL_AHEAD = 2;             // pieces fetched ahead of the one that is playing
const NEURAL_RETRY_AFTER_MS = 60000;

// Cut a long sentence at a comma / semicolon / space before `max`.
const cutLong = (sentence, max) => {
  const out = [];
  let rest = sentence;
  while (rest.length > max) {
    let at = Math.max(rest.lastIndexOf(", ", max), rest.lastIndexOf("; ", max), rest.lastIndexOf(": ", max));
    if (at < max * 0.4) at = rest.lastIndexOf(" ", max);
    if (at < max * 0.4) at = max;
    out.push(rest.slice(0, at + 1).trim());
    rest = rest.slice(at + 1).trim();
  }
  if (rest) out.push(rest);
  return out;
};

// Sentences end at . ! ? … (then a space or the end) or at a line break.
const splitForSpeech = (text, max = SPEECH_PIECE_CHARS) => {
  const sentences = [];
  String(text || "").replace(/\r/g, "").split(/\n+/).forEach((para) => {
    const found = para.trim().match(/.+?(?:[.!?…]+["'”’)\]]*(?:\s+|$)|$)/g) || [];
    found.forEach((s) => { if (s.trim()) sentences.push(s.trim()); });
  });
  const pieces = [];
  let current = "";
  sentences.forEach((sentence) => {
    cutLong(sentence, max).forEach((part) => {
      if (current && (current.length + 1 + part.length) > max) {
        pieces.push(current);
        current = part;
      } else {
        current = current ? `${current} ${part}` : part;
      }
    });
  });
  if (current) pieces.push(current);
  return pieces;
};

// Neural pieces: a short first piece, then pieces up to NEURAL_PIECE_CHARS.
const splitForNeural = (text) => {
  const pieces = splitForSpeech(text, NEURAL_PIECE_CHARS);
  if (pieces.length && pieces[0].length > NEURAL_FIRST_CHARS + 20) {
    pieces.splice(0, 1, ...cutLong(pieces[0], NEURAL_FIRST_CHARS));
  }
  return pieces;
};

let speechRun = 0;              // bumped by every start/stop; a stale run notices and quits
let speechEngine = "";          // "neural" or "device" while something is being read
let neuralFailedAt = 0;         // when the neural voice last failed; retried after a minute
let speechAudio = null;         // the one Audio element (kept, so a phone lets it play)
let speechUrls = [];            // blob URLs of fetched audio, freed on stop
let speechAbort = null;         // cancels the fetches still in flight
let speechCancelPiece = null;   // ends the piece that is playing (stop)
let speechAudioBusy = false;    // a piece is loaded: playing, or paused by the user
let speechGate = null;          // wakes the loop when resumed between two pieces
// A one-sample silent clip: played inside the tap so a phone's autoplay rule is satisfied.
const SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

const stopReadAloud = () => {
  speechRun += 1;
  if (speechAbort) { speechAbort.abort(); speechAbort = null; }
  if (speechCancelPiece) speechCancelPiece();
  if (speechGate) { speechGate(); speechGate = null; }
  if (speechAudio) {
    speechAudio.onended = speechAudio.onerror = null;
    speechAudio.pause();
    speechAudio.removeAttribute("src");
  }
  speechAudioBusy = false;
  speechUrls.forEach((url) => URL.revokeObjectURL(url));
  speechUrls = [];
  speechEngine = "";
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    window.speechSynthesis.resume();   // a cancel while paused can leave the next speech paused
  }
  resetSpeakButton();
};

const togglePauseReadAloud = () => {
  if (!speakingButton) return;
  speechPaused = !speechPaused;
  if (speechEngine === "neural") {
    if (speechPaused) {
      if (speechAudioBusy) speechAudio.pause();
    } else {
      if (speechGate) { speechGate(); speechGate = null; }
      if (speechAudioBusy && speechAudio.paused) speechAudio.play().catch(() => {});
    }
  } else if ("speechSynthesis" in window) {
    if (speechPaused) window.speechSynthesis.pause(); else window.speechSynthesis.resume();
  }
  paintSpeakButton();
};

const speakWithDevice = (pieces) => new Promise((resolve) => {
  if (!("speechSynthesis" in window) || !pieces.length) { resolve(); return; }
  pieces.forEach((piece, i) => {
    const u = new SpeechSynthesisUtterance(piece);
    if (i === pieces.length - 1) u.onend = u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
  });
  if (speechPaused) window.speechSynthesis.pause();
});

const fetchSpeechPiece = async (text, signal) => {
  const res = await fetch(API_BASE + "/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, voice: whisperSettings.ttsVoice, rate: whisperSettings.ttsRate || 0 }),
    signal,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return URL.createObjectURL(await res.blob());
};

const playSpeechUrl = (url) => new Promise((resolve, reject) => {
  const audio = speechAudio;
  const end = (err) => {
    speechCancelPiece = null;
    speechAudioBusy = false;
    audio.onended = audio.onerror = null;
    if (err) reject(err); else resolve();
  };
  speechCancelPiece = () => end();
  audio.onended = () => end();
  audio.onerror = () => end(new Error("the audio could not be played"));
  audio.src = url;
  speechAudioBusy = true;
  const started = audio.play();
  // A pause while it is still starting rejects with AbortError: that is not a failure.
  if (started && started.catch) started.catch((e) => { if (!(e && e.name === "AbortError")) end(e); });
});

const waitWhilePaused = async (run) => {
  while (speechPaused && run === speechRun) await new Promise((resolve) => { speechGate = resolve; });
};

// Plays the pieces in order, fetching the next NEURAL_AHEAD pieces while one plays.
// Resolves {done} at the end, {stopped} if stopped, {failedAt, error} on the first failure.
const speakWithNeural = async (pieces, run) => {
  const abort = new AbortController();
  speechAbort = abort;
  const jobs = new Map();
  const fetchPiece = (i) => {
    if (i >= pieces.length || jobs.has(i)) return;
    const job = fetchSpeechPiece(pieces[i], abort.signal).then((url) => {
      if (run !== speechRun) { URL.revokeObjectURL(url); throw new Error("stopped"); }
      speechUrls.push(url);
      return url;
    });
    job.catch(() => {});            // a piece nobody waits for must not report an error
    jobs.set(i, job);
  };
  for (let i = 0; i <= NEURAL_AHEAD; i += 1) fetchPiece(i);
  for (let i = 0; i < pieces.length; i += 1) {
    for (let ahead = 1; ahead <= NEURAL_AHEAD; ahead += 1) fetchPiece(i + ahead);
    let url;
    try {
      url = await jobs.get(i);
    } catch (error) {
      return run !== speechRun ? { stopped: true } : { failedAt: i, error };
    }
    await waitWhilePaused(run);
    if (run !== speechRun) return { stopped: true };
    try {
      await playSpeechUrl(url);
    } catch (error) {
      return run !== speechRun ? { stopped: true } : { failedAt: i, error };
    }
    speechUrls = speechUrls.filter((u) => u !== url);
    URL.revokeObjectURL(url);
    if (run !== speechRun) return { stopped: true };
  }
  return { done: true };
};

const startReadAloud = (btn, text) => {
  const neural = whisperSettings.neuralVoice !== false
    && whisperSettings.neuralInstalled !== false   // not installed: the device voice, quietly
    && typeof Audio !== "undefined"
    && Date.now() - neuralFailedAt > NEURAL_RETRY_AFTER_MS;
  const pieces = neural ? splitForNeural(text) : splitForSpeech(text);
  if (!pieces.length) return;
  stopReadAloud();
  const run = speechRun;
  speakingButton = btn;
  speechPaused = false;
  btn.classList.add("active");
  paintSpeakButton();
  const stop = document.createElement("button");
  stop.type = "button";
  stop.className = "msg-action";
  stop.dataset.act = "speak-stop";
  stop.setAttribute("aria-label", "Stop reading");
  stop.title = "Stop";
  stop.innerHTML = ICON_STOP;
  btn.after(stop);
  speakingStopButton = stop;
  if (btn.parentElement) btn.parentElement.classList.add("speaking");
  const finish = () => {
    if (run === speechRun && speakingButton === btn) resetSpeakButton();
  };
  if (!neural) {
    speechEngine = "device";
    speakWithDevice(pieces).finally(finish);
    return;
  }
  speechEngine = "neural";
  if (errorText.textContent.startsWith("Neural voice")) errorText.textContent = "";
  // Inside the tap: start the Audio element, so later pieces may play (phone autoplay rule).
  if (!speechAudio) speechAudio = new Audio();
  speechAudio.src = SILENT_WAV;
  speechAudio.play().catch(() => {});
  speakWithNeural(pieces, run).then((result) => {
    if (run !== speechRun || result.failedAt === undefined) return;
    // The neural voice failed: read the rest with the device voice and say why.
    neuralFailedAt = Date.now();
    speechEngine = "device";
    errorText.textContent = `Neural voice unavailable (${result.error && result.error.message || "error"}). Using the device voice.`;
    return speakWithDevice(pieces.slice(result.failedAt));
  }).finally(finish);
};
