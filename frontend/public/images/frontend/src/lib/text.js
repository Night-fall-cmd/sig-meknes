// Tiny, safe markdown subset for chat answers: paragraphs, bullets, numbered lists, **bold**, *italic*, `code`.
// Returns plain data (no HTML strings) so React renders it without dangerouslySetInnerHTML.
const INLINE = /(\*\*[^*\n]+\*\*|\*[^*\s][^*\n]*\*|`[^`\n]+`)/g;
const BULLET = /^\s*[-*•]\s+(.*)$/;
const ORDERED = /^\s*\d+[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,4}\s+(.*)$/;

export function parseInline(src) {
  const out = [];
  let last = 0;
  for (const m of String(src).matchAll(INLINE)) {
    if (m.index > last) out.push({ t: "text", v: src.slice(last, m.index) });
    const raw = m[0];
    if (raw.startsWith("**")) out.push({ t: "b", v: raw.slice(2, -2) });
    else if (raw.startsWith("`")) out.push({ t: "code", v: raw.slice(1, -1) });
    else out.push({ t: "i", v: raw.slice(1, -1) });
    last = m.index + raw.length;
  }
  if (last < src.length) out.push({ t: "text", v: src.slice(last) });
  return out;
}

export function parseBlocks(text) {
  const blocks = [];
  let current = null;
  const push = (type, tokens) => {
    if (current && current.type === type) current.items.push(tokens);
    else blocks.push((current = { type, items: [tokens] }));
  };
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    if (!line.trim()) {
      current = null;
      continue;
    }
    let m;
    if ((m = line.match(HEADING))) {
      current = null;
      blocks.push({ type: "h", items: [parseInline(m[1])] });
    } else if ((m = line.match(BULLET))) push("ul", parseInline(m[1]));
    else if ((m = line.match(ORDERED))) push("ol", parseInline(m[1]));
    else push("p", parseInline(line.trim()));
  }
  return blocks;
}
