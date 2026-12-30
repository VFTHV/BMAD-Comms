// #109: Read aloud. With an Azure Speech key saved, the text is spoken by a
// Microsoft neural voice: it is cut at sentence ends into short pieces, the next
// pieces are fetched while one plays, and they play back to back. Without a key
// (or if Microsoft cannot be reached) the device voice speaks the same pieces.
// Secrets are never read out (messageText says "hidden").
const FIRST_SPEECH_CHARS = 140;   // small first piece: sound starts quickly
const SPEECH_PIECE_CHARS = 300;
const SPEECH_LOOKAHEAD = 3;       // pieces requested ahead of the one playing
const SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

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
const splitForSpeech = (text, first = FIRST_SPEECH_CHARS, max = SPEECH_PIECE_CHARS) => {
  const sentences = [];
  String(text || "").replace(/\r/g, "").split(/\n+/).forEach((para) => {
    const found = para.trim().match(/.+?(?:[.!?…]+["'”’)\]]*(?:\s+|$)|$)/g) || [];
    found.forEach((s) => { if (s.trim()) sentences.push(s.trim()); });
  });
  const pieces = [];
  let current = "";
  sentences.forEach((sentence) => {
    const limit = pieces.length === 0 ? first : max;
    cutLong(sentence, max).forEach((part) => {
      const lim = pieces.length === 0 ? first : limit;
      if (current && (current.length + 1 + part.length) > lim) {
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

const speechAudio = new Audio();
let speechRun = 0;              // bumped by every start/stop; stale runs notice and quit
let speechUrls = [];
let speechAborts = [];
let speechBlockedByBrowser = false;

const useMicrosoftVoice = () => whisperSettings.useMicrosoftVoice !== false
  && whisperSettings.hasSpeechKey === true && !speechBlockedByBrowser;

const stopReadAloud = () => {
  speechRun += 1;
  speechAborts.forEach((c) => { try { c.abort(); } catch {} });
  speechAborts = [];
  try { speechAudio.pause(); } catch {}
  speechAudio.removeAttribute("src");
  speechUrls.forEach((u) => URL.revokeObjectURL(u));
  speechUrls = [];
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  resetSpeakButton();
};

const fetchSpeech = async (piece, run) => {
  const ctrl = new AbortController();
  speechAborts.push(ctrl);
  const res = await fetch(API_BASE + "/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: piece }),
    signal: ctrl.signal,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  const blob = await res.blob();
  if (run !== speechRun) return "";
  const url = URL.createObjectURL(blob);
  speechUrls.push(url);
  return url;
};

const playUrl = (url, run) => new Promise((resolve, reject) => {
  const done = () => { speechAudio.onended = speechAudio.onerror = null; resolve(); };
  speechAudio.onended = done;
  speechAudio.onerror = () => { speechAudio.onended = speechAudio.onerror = null; reject(new Error("playback failed")); };
  speechAudio.src = url;
  const p = speechAudio.play();
  if (p && p.catch) p.catch((err) => { speechAudio.onended = speechAudio.onerror = null; reject(err); });
});

const speakWithDevice = (pieces, run) => new Promise((resolve) => {
  if (!("speechSynthesis" in window) || !pieces.length) { resolve(); return; }
  pieces.forEach((piece, i) => {
    const u = new SpeechSynthesisUtterance(piece);
    if (i === pieces.length - 1) u.onend = u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
  });
});

const runReadAloud = async (btn, pieces, run) => {
  let spoken = 0;   // pieces the Microsoft voice has finished
  if (useMicrosoftVoice()) {
    try {
      const queue = [];
      const request = (i) => {
        if (i >= pieces.length) return;
        queue[i] = fetchSpeech(pieces[i], run);
        queue[i].catch(() => {});   // a request nobody awaits yet must not raise an unhandled rejection
      };
      for (let i = 0; i < Math.min(SPEECH_LOOKAHEAD, pieces.length); i += 1) request(i);
      while (spoken < pieces.length) {
        const url = await queue[spoken];
        if (run !== speechRun) return;
        request(spoken + SPEECH_LOOKAHEAD);
        await playUrl(url, run);
        URL.revokeObjectURL(url);
        spoken += 1;
      }
      return;
    } catch (err) {
      if (run !== speechRun) return;
      console.warn("Read aloud: Microsoft voice failed, using the device voice", err);
      // The browser may refuse sound without a tap; do not try Microsoft again until reload.
      if (err && err.name === "NotAllowedError") speechBlockedByBrowser = true;
      btn.title = `Microsoft voice failed (${err && err.message ? err.message : "error"}); using the device voice`;
      speechAborts.forEach((c) => { try { c.abort(); } catch {} });
      speechAborts = [];
    }
  }
  // Device voice: the pieces the Microsoft voice did not finish.
  await speakWithDevice(pieces.slice(spoken), run);
};

const startReadAloud = (btn, text) => {
  const pieces = splitForSpeech(text);
  if (!pieces.length) return;
  stopReadAloud();
  const run = speechRun;
  // Playing something inside the tap lets the phone browser play the later pieces.
  try { speechAudio.src = SILENT_WAV; const p = speechAudio.play(); if (p && p.catch) p.catch(() => {}); } catch {}
  speakingButton = btn;
  btn.innerHTML = ICON_STOP;
  btn.classList.add("active");
  btn.setAttribute("aria-label", "Stop reading");
  btn.title = "Stop";
  runReadAloud(btn, pieces, run).finally(() => {
    if (run === speechRun && speakingButton === btn) resetSpeakButton();
  });
};
