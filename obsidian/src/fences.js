// Finding the ```ice block around a line of Markdown. Pure.

// Fences may sit in a quote or callout ("> ```ice").
const FENCE = /^(?:\s*>)*\s*(`{3,}|~{3,})\s*(.*)$/;

// The ice block containing `line` (fence lines included) as {open, close}, or null. close is `count` when the
// block is never closed.
export function iceBlockAt(count, getLine, line) {
  let fence = '', ice = false, open = -1;
  for (let i = 0; i < count; i++) {
    const m = FENCE.exec(getLine(i));
    if (!fence) {
      if (i > line) return null;
      if (m && !(m[1][0] === '`' && m[2].includes('`'))) { fence = m[1]; ice = /^ice(?![\w-])/.test(m[2]); open = i; }
    } else if (m && m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) {
      if (line >= open && line <= i) return ice ? { open, close: i } : null;
      fence = '';
    }
  }
  return fence && ice && line >= open ? { open, close: count } : null;
}

// How many characters of quote markers line `i` of the block carries.
export function quoteLength(getLine, { open }, i) {
  const depth = (/^(?:\s*>)*/.exec(getLine(open))[0].match(/>/g) || []).length;
  return depth ? new RegExp(`^(?:\\s*>){0,${depth}} ?`).exec(getLine(i))[0].length : 0;
}

// A block's source without the quote markers its lines carry.
export function blockSource(getLine, block) {
  const lines = [];
  for (let i = block.open + 1; i < block.close; i++) lines.push(getLine(i).slice(quoteLength(getLine, block, i)));
  return lines.join('\n');
}

// Between editor positions {line, ch} and offsets into blockSource().
export function toOffset(getLine, block, { line, ch }) {
  let offset = 0;
  for (let i = block.open + 1; i < line; i++) offset += getLine(i).length - quoteLength(getLine, block, i) + 1;
  return offset + Math.max(0, ch - quoteLength(getLine, block, line));
}

export function toPosition(getLine, block, offset) {
  for (let line = block.open + 1; ; line++) {
    const quote = quoteLength(getLine, block, line), length = getLine(line).length - quote;
    if (offset <= length || line + 1 >= block.close) return { line, ch: quote + Math.min(offset, length) };
    offset -= length + 1;
  }
}
