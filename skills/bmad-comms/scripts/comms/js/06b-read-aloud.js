// #109, #127: Read aloud with the device's own voice (speechSynthesis), with Pause / Play and Stop. The text is cut
// at sentence ends into short pieces that are queued one after another, so a long
// message is not cut off by the browser. Secrets are never read out
// (messageText says "hidden").
const SPEECH_PIECE_CHARS = 300;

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

let speechRun = 0;              // bumped by every start/stop; a stale run notices and quits

const stopReadAloud = () => {
  speechRun += 1;
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    window.speechSynthesis.resume();   // a cancel while paused can leave the next speech paused
  }
  resetSpeakButton();
};

const togglePauseReadAloud = () => {
  if (!speakingButton || !("speechSynthesis" in window)) return;
  speechPaused = !speechPaused;
  if (speechPaused) window.speechSynthesis.pause(); else window.speechSynthesis.resume();
  paintSpeakButton();
};

const speakWithDevice = (pieces) => new Promise((resolve) => {
  if (!("speechSynthesis" in window) || !pieces.length) { resolve(); return; }
  pieces.forEach((piece, i) => {
    const u = new SpeechSynthesisUtterance(piece);
    if (i === pieces.length - 1) u.onend = u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
  });
});

const startReadAloud = (btn, text) => {
  const pieces = splitForSpeech(text);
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
  speakWithDevice(pieces).finally(() => {
    if (run === speechRun && speakingButton === btn) resetSpeakButton();
  });
};
