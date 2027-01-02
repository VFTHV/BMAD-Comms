// Markdown in chat cards (owner request 2027-01-02): message text is shown as
// Markdown so long agent reports are readable. Supported: headings (#..######),
// bold **x** / __x__, italic *x* / _x_, ~~strikethrough~~, inline `code`,
// fenced ```code blocks```, - / * / + and 1. lists, > quotes, --- rules,
// pipe tables, [text](url) links and bare URLs. All text is escaped first; raw
// HTML is never rendered. {{secret:name}} placeholders are masked as before.
const mdUrlRe = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"']+)/g;

const mdLinkHtml = (url, text) => {
  let clean = url;
  let trailing = "";
  const punct = clean.match(/[.,;:!?]+$/);
  if (punct) {
    trailing = punct[0];
    clean = clean.slice(0, -punct[0].length);
  }
  while (clean.endsWith(")")) {
    const opens = (clean.match(/\(/g) || []).length;
    const closes = (clean.match(/\)/g) || []).length;
    if (opens >= closes) break;
    trailing = ")" + trailing;
    clean = clean.slice(0, -1);
  }
  return `<a href="${esc(clean)}" target="_blank" rel="noopener noreferrer">${esc(text || clean)}</a>${esc(trailing)}`;
};

// Inline Markdown for one line / paragraph of raw text.
const mdInline = (raw) => {
  const stash = [];
  const keep = (html) => `\u0001${stash.push(html) - 1}\u0002`;
  let s = String(raw ?? "");
  // inline code and links are pulled out first so emphasis cannot touch them
  s = s.replace(/`([^`\n]+)`/g, (_m, code) => keep(`<code>${esc(code)}</code>`));
  s = s.replace(mdUrlRe, (m, text, url1, url2) =>
    keep(url1 !== undefined ? mdLinkHtml(url1, text) : mdLinkHtml(url2)));
  s = esc(s);
  s = s
    .replace(/\*\*([^*\n]+?)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_\n]+?)__/g, "<strong>$1</strong>")
    .replace(/~~([^~\n]+?)~~/g, "<del>$1</del>")
    .replace(/(^|[^*\w])\*([^*\n]+?)\*(?!\*)/g, "$1<em>$2</em>")
    .replace(/(^|[\s(])_([^_\n]+?)_(?=$|[\s).,;:!?])/g, "$1<em>$2</em>");
  s = s.replace(/\u0001(\d+)\u0002/g, (_m, i) => stash[Number(i)]);
  return maskSecrets(s);
};

const mdIsList = (line) => /^\s*(?:[-*+]|\d+[.)])\s+/.test(line);
const mdIsOrdered = (line) => /^\s*\d+[.)]\s+/.test(line);

// Block Markdown: splits raw message text into HTML blocks.
const mdBlocks = (raw, preview = false) => {
  const lines = String(raw ?? "").replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      const lang = line.trim().slice(3).trim();
      const buf = [];
      i += 1;
      while (i < lines.length && !/^\s*```/.test(lines[i])) { buf.push(lines[i]); i += 1; }
      i += 1;   // closing fence (an unclosed fence runs to the end)
      out.push(`<pre class="md-code"><code>${esc(buf.join("\n"))}</code></pre>`);
      if (preview) break;
      continue;
    }
    if (/^\s*$/.test(line)) { i += 1; continue; }
    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) { out.push("<hr>"); i += 1; continue; }
    const h = line.match(/^\s*(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) {
      const lvl = Math.min(h[1].length + 2, 6);
      out.push(`<h${lvl} class="md-h">${mdInline(h[2])}</h${lvl}>`);
      i += 1;
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ""));
        i += 1;
      }
      out.push(`<blockquote>${buf.map((b) => mdInline(b)).join("<br>")}</blockquote>`);
      continue;
    }
    if (mdIsList(line)) {
      const ordered = mdIsOrdered(line);
      const items = [];
      while (i < lines.length && mdIsList(lines[i]) && mdIsOrdered(lines[i]) === ordered) {
        items.push(lines[i].replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ""));
        i += 1;
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !mdIsList(lines[i])) {
          items[items.length - 1] += "\n" + lines[i].trim();
          i += 1;
        }
      }
      const tag = ordered ? "ol" : "ul";
      out.push(`<${tag}>${items.map((it) => `<li>${mdInline(it).replace(/\n/g, "<br>")}</li>`).join("")}</${tag}>`);
      continue;
    }
    if (/\|/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}:?\s*\|/.test(lines[i + 1])) {
      const splitRow = (l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
      const head = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && /\|/.test(lines[i]) && lines[i].trim()) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      out.push(`<div class="md-table-wrap"><table class="md-table"><thead><tr>` +
        head.map((c) => `<th>${mdInline(c)}</th>`).join("") +
        `</tr></thead><tbody>` +
        rows.map((r) => `<tr>${r.map((c) => `<td>${mdInline(c)}</td>`).join("")}</tr>`).join("") +
        `</tbody></table></div>`);
      continue;
    }
    const buf = [];
    while (i < lines.length && !/^\s*$/.test(lines[i]) && !/^\s*```/.test(lines[i]) &&
      !/^\s*#{1,6}\s+/.test(lines[i]) && !mdIsList(lines[i]) && !/^\s*>\s?/.test(lines[i]) &&
      !/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(lines[i])) {
      buf.push(lines[i]);
      i += 1;
    }
    out.push(`<p>${buf.map((b) => mdInline(b)).join("<br>")}</p>`);
  }
  return out.join("");
};
