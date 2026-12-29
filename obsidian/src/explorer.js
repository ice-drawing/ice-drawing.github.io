// The glyph explorer: live preview of the block at the cursor (tap it to move the cursor), editing keys, and the web app's browse panel.
// Hosted by a sidebar view on desktop and a modal on phones (main.js).
import { tokenize } from '../../js/parse.js';
import { renderTokens } from '../../js/render.js';
import { renderCredits } from '../../js/credits.js';
import { glyphRef, graphemes } from '../../js/glyphs.js';
import { attachBrowser } from '../../js/browser.js';
import { iceBlockAt, blockSource, quoteLength, toOffset, toPosition } from './fences.js';

// target() returns the editor to write into, or null.
export function mountExplorer(root, plugin, target) {
  root.empty();
  root.addClass('ice-drawing', 'ice-explorer');
  // Download progress, or an offer to resume or to get the sets an older pack lacks.
  const banner = root.createDiv({ cls: 'ice-banner' });
  let turn = 0;
  async function drawBanner() {
    const mine = ++turn;
    const job = plugin.job;
    const { info, partial } = job ? {} : await plugin.pack.status();
    if (dead || mine !== turn) return;
    const text = job ? job.text : !info ? '' : partial ? 'A download was interrupted.' : info.format === 1 ? 'More glyph sets are available.' : '';
    banner.hidden = !text;
    banner.empty();
    if (!text) return;
    banner.createSpan({ text });
    const button = banner.createEl('button', { text: job ? 'Cancel' : partial ? 'Resume' : 'Download (about 115 MB)' });
    button.onclick = () => job ? plugin.cancel() : void plugin.download();
  }
  let unsubscribe = null;
  const preview = root.createDiv({ cls: 'ice-preview' });
  const bar = root.createDiv({ cls: 'ice-bar' });
  const status = bar.createSpan({ cls: 'ice-status' });
  const key = (text, label, cls) => bar.createEl('button', { text, cls, attr: { 'aria-label': label } });
  const left = key('◀', 'Cursor back', 'ice-left'), right = key('▶', 'Cursor forward', 'ice-right');
  const space = key('␣', 'Insert space', 'ice-space'), enter = key('↵', 'Insert line break', 'ice-enter');
  const del = key('⌫', 'Delete backwards', 'ice-del');
  const body = root.createDiv({ cls: 'ice-body' });
  let registry = null, dead = false;

  const blockOf = editor => iceBlockAt(editor.lineCount(), i => editor.getLine(i), editor.getCursor().line);
  const onFence = (editor, b) => b && (editor.getCursor().line === b.open || editor.getCursor().line === b.close);

  function refresh() {
    if (dead || !registry) return;
    const editor = target(), block = editor && blockOf(editor);
    status.setText(!editor ? 'Open a note in editing view' : !block ? 'Cursor is not in an ice block'
      : onFence(editor, block) ? 'Cursor is on a ``` line' : '');
    if (!block) { preview.empty(); return; }
    const getLine = i => editor.getLine(i);
    const tokens = tokenize(blockSource(getLine, block));
    // Keep the glyph boxes already drawn (a new one would blink while its artwork loads) and the scroll position.
    const reuse = new Map(), top = preview.scrollTop;
    for (const el of preview.querySelectorAll('.g')) {
      if (!reuse.has(el.dataset.spec)) reuse.set(el.dataset.spec, []);
      reuse.get(el.dataset.spec).push(el);
    }
    const story = renderTokens(tokens, registry, { reuse, positions: true });
    // Somewhere for the cursor to be after the last glyph, including on an empty last line.
    const length = blockSource(getLine, block).length;
    const tail = createTail(length);
    const caret = document.createElement('div');
    caret.className = 'ice-caret';
    preview.replaceChildren(story, tail, renderCredits(tokens, registry), caret);
    preview.scrollTop = top;
    const cursor = editor.getCursor();
    if (cursor.line <= block.open || cursor.line >= block.close) { caret.remove(); return; }
    // Before the first thing that ends after the cursor.
    const offset = toOffset(getLine, block, cursor);
    const next = units().find(u => +u.dataset.end > offset) ?? tail;
    const p = preview.getBoundingClientRect(), r = next.getClientRects()[0];
    if (!r) return;
    Object.assign(caret.style, { left: `${r.left - p.left + preview.scrollLeft}px`, top: `${r.top - p.top + preview.scrollTop}px`, height: `${r.height}px` });
    // Keep it in sight.
    if (r.top < p.top) preview.scrollTop -= p.top - r.top + 8;
    else if (r.bottom > p.bottom) preview.scrollTop += r.bottom - p.bottom + 8;
  }

  function createTail(length) {
    const tail = document.createElement('span');
    tail.textContent = '\u200b';
    tail.dataset.at = length; tail.dataset.end = length + 1;
    tail.className = 'ice-tail';
    return tail;
  }
  const units = () => [...preview.querySelectorAll('[data-at]')];

  function moveTo(editor, block, offset) {
    editor.setCursor(toPosition(i => editor.getLine(i), block, offset));
    editor.scrollIntoView({ from: editor.getCursor(), to: editor.getCursor() });
    refresh();
  }

  // A tap puts the cursor before or after the nearest thing, whichever half was tapped.
  preview.onclick = e => {
    if (e.target.closest('.credits')) return;
    e.preventDefault();  // links in the text are being edited, not followed
    const editor = target(), block = editor && blockOf(editor);
    if (!block) return;
    let best = null;
    for (const u of units()) {
      const r = u.getClientRects()[0];
      if (!r) continue;
      const dy = Math.max(0, r.top - e.clientY, e.clientY - r.bottom), dx = Math.max(0, r.left - e.clientX, e.clientX - r.right);
      if (!best || dy < best.dy || (dy === best.dy && dx < best.dx)) best = { u, r, dy, dx };
    }
    if (!best) return;
    const { u, r } = best;
    // Line breaks and the end have no width to speak of: the cursor goes before them.
    const after = u !== preview.querySelector('.ice-tail') && u.textContent !== '\n' && e.clientX > r.left + r.width / 2;
    moveTo(editor, block, +(after ? u.dataset.end : u.dataset.at));
  };

  // ◀ and ▶ step over one glyph or character.
  function step(forward) {
    const editor = writable(), block = editor && blockOf(editor);
    if (!block) return;
    const offset = toOffset(i => editor.getLine(i), block, editor.getCursor());
    const list = units().filter(u => !u.classList.contains('ice-tail'));
    const u = forward ? list.find(u => +u.dataset.end > offset) : list.findLast(u => +u.dataset.at < offset);
    if (u) moveTo(editor, block, +(forward ? u.dataset.end : u.dataset.at));
  }
  left.onclick = () => step(false);
  right.onclick = () => step(true);

  // Type text over the selection.
  function type(text) {
    const editor = writable();
    if (editor && blockOf(editor)) edit(editor, text, editor.getCursor('from'), editor.getCursor('to'));
  }
  space.onclick = () => type('{sp}');  // plain spaces aren't drawn
  enter.onclick = () => {
    const editor = writable(), block = editor && blockOf(editor);
    if (!block) return;
    const { line } = editor.getCursor('from');
    type('\n' + editor.getLine(line).slice(0, quoteLength(i => editor.getLine(i), block, line)));
  };

  function writable() {
    const editor = target();
    if (!editor) { plugin.notice('Open a note in editing view first'); return null; }
    if (onFence(editor, blockOf(editor))) { plugin.notice('Move the cursor inside the ice block'); return null; }
    return editor;
  }

  // Replace from..to and leave the cursor after the new text, without focusing the editor (no keyboard on phones).
  function edit(editor, text, from, to) {
    const offset = editor.posToOffset(from) + text.length;
    editor.replaceRange(text, from, to);
    editor.setCursor(editor.offsetToPos(offset));
    editor.scrollIntoView({ from: editor.getCursor(), to: editor.getCursor() });
    refresh();
  }

  function pick(g, asName) {
    const editor = writable();
    if (!editor) return;
    const r = glyphRef(registry, g, asName);
    edit(editor, r.char ?? `{${r.id}}`, editor.getCursor('from'), editor.getCursor('to'));
    plugin.remember(g);
  }

  del.onclick = () => {
    const editor = writable();
    if (!editor) return;
    let from = editor.getCursor('from');
    const to = editor.getCursor('to');
    if (from.line === to.line && from.ch === to.ch) {
      const before = editor.getLine(from.line).slice(0, from.ch), block = blockOf(editor);
      const quote = block ? quoteLength(i => editor.getLine(i), block, from.line) : 0;
      if (before.length > quote) {  // a whole {glyph} or tag at once, else one character
        const last = before.match(/(?:\{[^{}\n]+\}|<[^<>\n]+>)$/)?.[0] ?? graphemes(before).pop();
        from = { line: from.line, ch: from.ch - last.length };
      } else {
        if (from.line === 0 || (block && from.line === block.open + 1)) return;
        from = { line: from.line - 1, ch: editor.getLine(from.line - 1).length };
      }
    }
    edit(editor, '', from, to);
  };

  unsubscribe = plugin.onJob(drawBanner);
  drawBanner();

  (async () => {
    status.setText('Loading glyphs…');
    registry = await plugin.registry();
    if (dead) return;
    if (!registry) {
      status.setText('');
      for (const b of bar.querySelectorAll('button')) b.hide();
      plugin.downloadPrompt(body);
      return;
    }
    const browser = body.createDiv({ cls: 'browser' });
    const input = browser.createEl('input', { type: 'search', cls: 'ice-search', attr: { placeholder: 'Search glyphs…' } });
    const grid2 = browser.createDiv({ cls: 'browse-body' });
    const tree = grid2.createDiv().createDiv({ cls: 'tree' });
    const right = grid2.createDiv();
    const grid = right.createDiv({ cls: 'grid' });
    const detail = right.createDiv({ cls: 'detail' });
    attachBrowser({ input, tree, grid, detail }, registry, pick);
    refresh();
  })();

  return { refresh, destroy() { dead = true; unsubscribe(); root.empty(); } };
}
