import Plugin from '../src/main.js';
import { MarkdownView, notices } from './obsidian-shim.js';
import { memoryAdapter, packTests } from './packs.js';
import './measure.js';
import { iceBlockAt, blockSource, toOffset, toPosition } from '../src/fences.js';

function editorFor(text) {
  let lines = text.split('\n'), cur = { line: 0, ch: 0 };
  const off = p => lines.slice(0, p.line).reduce((n, l) => n + l.length + 1, 0) + p.ch;
  const pos = n => { const a = lines.join('\n').slice(0, n).split('\n'); return { line: a.length - 1, ch: a.at(-1).length }; };
  return {
    getValue: () => lines.join('\n'), lineCount: () => lines.length, getLine: i => lines[i],
    getCursor: () => ({ ...cur }), setCursor: p => { cur = { ...p }; }, posToOffset: off, offsetToPos: pos,
    replaceRange(t, a, b = a) { const v = lines.join('\n'); lines = (v.slice(0, off(a)) + t + v.slice(off(b))).split('\n'); },
    scrollIntoView() {}, focus() {},
  };
}

const wait = (f, ms = 20000) => new Promise((ok, no) => {
  const t0 = Date.now();
  (function poll() { const v = f(); if (v) ok(v); else if (Date.now() - t0 > ms) no(new Error('timeout ' + f)); else setTimeout(poll, 30); })();
});
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'ok ' : 'FAIL'} ${name} ${extra}`);

window.run = async () => {
  const adapter = memoryAdapter(), files = adapter.files;
  const editor = editorFor('intro\n```ice\n{maki/cafe} 🍎→ {openmoji/ice:fh}\n\n```\nafter');
  const view = Object.assign(new MarkdownView(), { editor, getMode: () => 'source' });
  const app = { vault: { adapter, on: () => null }, workspace: { onLayoutReady: f => f(), getActiveViewOfType: () => view, getMostRecentLeaf: () => null, on: () => null } };
  const plugin = new Plugin(app, { dir: 'p' });
  await plugin.onload();

  const doc = ['````md', '```ice', 'x', '```', '````', '> ```ice', '> {a}', '> ```', '~~~ice', 'y'];
  const at = l => iceBlockAt(doc.length, i => doc[i], l);
  const q1 = ['> ```ice', '> a {b}', '> cd', '> ```'], quoted = i => q1[i], qb = iceBlockAt(4, quoted, 1);
  check('quoted offsets', toOffset(quoted, qb, { line: 2, ch: 3 }) === 7 && toPosition(quoted, qb, 7).line === 2 && toPosition(quoted, qb, 7).ch === 3);
  check('fences', !at(2) && at(6)?.open === 5 && at(9)?.close === 10 && blockSource(i => doc[i], at(6)) === '{a}');

  const el = document.body.createDiv();
  let child; plugin.processor('{maki/cafe} 🍎 {openmoji/ice:red} hi', el, { addChild: c => { child = c; c.onload(); } });
  await wait(() => el.querySelector('button'));
  check('no pack: prompt', el.textContent.includes('Download glyph pack'));

  await plugin.download();
  check('download', files.has('p/pack/installed.json'), `${files.size} files; ${notices.at(-1).textContent}`);
  check('lazy registry', plugin.loaded?.all.length > 70000, `${plugin.loaded?.all.length}`);
  await wait(() => el.querySelector('.layer.svg.inline svg') && el.querySelector('.layer.img img'));
  check('block renders', !el.querySelector('.unknown, button'));
  const again = document.body.createDiv();  // as after an edit: no waiting for artwork already in memory
  plugin.processor('{maki/cafe} {openmoji/ice:red}', again, { addChild: c => c.onload() });
  check('redraw has art at once', !!again.querySelector('.layer.svg.inline svg') && !!again.querySelector('.layer.img img'));
  plugin.pack.shards.clear(); plugin.pack.cached = 0;  // as when a text needs more shards than are kept
  again.empty();
  plugin.processor('{maki/cafe} {openmoji/ice:red}', again, { addChild: c => c.onload() });
  check('redraw without the shards', !!again.querySelector('.layer.svg.inline svg') && !!again.querySelector('.layer.img img'));
  again.remove();

  const s = plugin.suggest;
  const type = async (line, ch, shift) => {
    editor.setCursor({ line, ch });
    const ctx = s.onTrigger(editor.getCursor(), editor);
    if (!ctx) return null;
    s.context = { ...ctx, editor };
    return s.getSuggestions(ctx);
  };
  editor.replaceRange('{cafe}', { line: 3, ch: 0 }); // auto-paired brace after the cursor
  let list = await type(3, 5);
  s.selectSuggestion(list.find(x => x.source === 'maki'), {});
  check('suggest picture, past }', editor.getLine(3) === '{maki/cafe}' && editor.getCursor().ch === 11, editor.getLine(3));
  editor.replaceRange('{red-apple}', { line: 3, ch: 11 });
  list = await type(3, 21);
  s.selectSuggestion(list.find(x => x.source === 'emoji'), {});
  check('suggest emoji', editor.getLine(3) === '{maki/cafe}🍎', editor.getLine(3));
  check('bare { gives recents', (editor.replaceRange('{', editor.getCursor()), (await type(3, editor.getCursor().ch + 1))?.length === 2));
  check('no trigger outside ice', s.onTrigger({ line: 5, ch: 5 }, editorFor('a\n\n\n\n\n{caf')) === null);
  editor.replaceRange('', { line: 3, ch: editor.getLine(3).length - 1 }, { line: 3, ch: editor.getLine(3).length });

  editor.setCursor({ line: 3, ch: editor.getLine(3).length });
  await plugin.openExplorer();
  const m = plugin.modal.modalEl;
  await wait(() => m.querySelector('.cell'));
  const q = m.querySelector('.ice-search'); q.value = 'cafe'; q.dispatchEvent(new Event('input'));
  const cell = await wait(() => [...m.querySelectorAll('.cell')].find(c => c.title.startsWith('cafe ·')));
  cell.click(); cell.click();
  const picked = editor.getLine(3);
  check('multi-pick at cursor', /^\{maki\/cafe\}🍎(\{[\w-]+\/cafe\}){2}$/.test(picked), picked);
  m.querySelector('.ice-del').click();
  check('⌫ removes whole glyph', editor.getLine(3).match(/cafe/g).length === 2, editor.getLine(3));
  check('explorer preview + credits', m.querySelectorAll('.ice-preview .g').length >= 3 && !!m.querySelector('.ice-preview .credits li'));
  const pv = m.querySelector('.ice-preview'), kept = pv.querySelector('.g');
  cell.click();
  check('re-render keeps drawn glyphs', kept.isConnected);
  m.querySelector('.ice-del').click();
  // Emoji are bare characters in the text, and must count when finding the cursor in the preview.
  const saved = editor.getValue(), back = editor.getCursor();
  editor.replaceRange('🍎\n'.repeat(30), { line: 3, ch: 0 });
  editor.setCursor({ line: 23, ch: 2 });
  cell.click();
  const caretSeen = () => { const c = pv.querySelector('.ice-caret').getBoundingClientRect(), box = pv.getBoundingClientRect(); return c.top >= box.top - 1 && c.bottom <= box.bottom + 1; };
  check('preview follows cursor among emoji', caretSeen());
  const tap = (u, f) => { const r = u.getClientRects()[0]; u.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + r.width * f, clientY: r.top + r.height / 2 })); };
  const cursor = () => `${editor.getCursor().line}:${editor.getCursor().ch}`;
  const apple = () => pv.querySelectorAll('.ch')[20];  // on line 3 + 19 or so
  tap(apple(), 0.2); const first = editor.getCursor();
  tap(apple(), 0.8); const second = editor.getCursor();
  check('tap places cursor', first.line === second.line && second.ch - first.ch === 2 && caretSeen(), `${first.line}:${first.ch} ${cursor()}`);
  m.querySelector('.ice-left').click(); const l = cursor();
  m.querySelector('.ice-right').click();
  check('◀ ▶ step', l === `${first.line}:${first.ch}` && cursor() === `${second.line}:${second.ch}`, `${l} ${cursor()}`);
  m.querySelector('.ice-space').click(); m.querySelector('.ice-enter').click();
  check('space and newline', editor.getLine(second.line) === '🍎{sp}' && cursor() === `${second.line + 1}:0`, editor.getLine(second.line));
  editor.replaceRange(saved, { line: 0, ch: 0 }, editor.offsetToPos(editor.getValue().length));
  editor.setCursor(back);
  await wait(() => m.querySelector('.cell .layer.svg[style*="--src"], .cell .layer.img img'));
  check('grid art', true);
  editor.setCursor({ line: 1, ch: 0 });
  const before = editor.getValue(); cell.click();
  check('no insert on fence line', editor.getValue() === before);
  plugin.modal.close();
  await packTests(plugin, check);
  plugin.openExplorer();
  await wait(() => plugin.modal.modalEl.querySelector('.cell'));
  const m2 = plugin.modal.modalEl, q2 = m2.querySelector('.ice-search');
  window.shot = () => { el.hidden = true; editor.setCursor({ line: 3, ch: 0 }); q2.value = ''; q2.dispatchEvent(new Event('input')); [...m2.querySelectorAll('.tree button.src')].find(b => b.textContent === 'OpenMoji').click(); };
  return results.join('\n');
};
