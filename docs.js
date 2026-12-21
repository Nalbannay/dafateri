// Typed documents: a formatted page, saved as clean HTML, exported to PDF and Word.
'use strict';
const Doc = (() => {
  const page = $('page'); let id = null, dirty = 0, t = 0, u = 0, range = null;
  const item = () => Store.S.items.get(id);
  const TAGS = ['p', 'div', 'br', 'h1', 'h2', 'h3', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'span', 'font', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'colgroup', 'col', 'blockquote', 'hr', 'img', 'a', 'sup', 'sub'];
  const clean = (h, paste) => DOMPurify.sanitize(h, { ALLOWED_TAGS: TAGS, ALLOWED_ATTR: ['dir', 'colspan', 'rowspan', 'data-b', 'href', 'align', 'color', 'face', ...(paste ? ['src'] : ['style', 'class', 'width'])], ALLOW_DATA_ATTR: false, ADD_ATTR: ['data-b'] });
  const html = () => { const c = page.cloneNode(true); c.querySelectorAll('img').forEach(i => i.dataset.b ? i.removeAttribute('src') : i.remove()); return clean(c.innerHTML); };
  const showPics = root => Promise.all([...root.querySelectorAll('img[data-b]')].map(async i => { try { i.src = await Store.blobURL(i.dataset.b); await i.decode(); } catch { i.alt = 'صورة مو موجودة على هالجهاز'; } }));
  // pictures that arrive inside pasted or imported text become stored files
  async function adopt(root) {
    for (const i of root.querySelectorAll('img:not([data-b])')) {
      try { const m = /^data:(image\/[\w+.-]+);base64,(.*)$/s.exec(i.getAttribute('src') || ''); if (!m) { i.remove(); continue; } const s = await Ink.shrink(new Blob([Uint8Array.from(atob(m[2]), c => c.charCodeAt(0))], { type: m[1] }), 1600); i.dataset.b = await Store.addBlob(s.blob); } catch { i.remove(); }
    }
  }
  const plain = root => (root.innerText || root.textContent || '').replace(/\s+/g, ' ').trim();
  function count() { const n = plain(page) ? plain(page).split(' ').length : 0; $('dcount').textContent = n ? `${ar(n)} كلمة` : ''; page.classList.toggle('empty', !n && !page.querySelector('img,table,li')); }

  async function open(i) {
    id = i; $('doc').hidden = false; $('lib').hidden = true; $('dTitle').textContent = item().title; page.contentEditable = 'false'; page.replaceChildren(); page.classList.remove('empty'); tools();
    try { const r = await Store.getContent(i, item().cu || 0); if (id !== i) return; u = r?.u || 0; page.innerHTML = clean(r?.d.h || '<p><br></p>'); }
    catch { page.textContent = 'ما قدرت أنزل المستند. تأكدي من النت وارجعي افتحيه.'; return; }
    page.contentEditable = 'true'; showPics(page); count(); range = null; H = [{ h: html(), c: 0 }]; hi = 0; $('dview').scrollTop = 0;
    try { document.execCommand('styleWithCSS', false, true); document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { }
    if (!plain(page)) page.focus();
  }
  // undo: snapshots of the whole text, with the caret kept as a character position
  let H = [], hi = 0, ht = 0;
  const caret = () => { const s = getSelection(); if (!s.rangeCount || !page.contains(s.anchorNode)) return 0; const r = document.createRange(); r.selectNodeContents(page); r.setEnd(s.anchorNode, s.anchorOffset); return r.toString().length; };
  const snap = () => { clearTimeout(ht); const h = html(); if (H[hi]?.h === h) return; H = H.slice(0, hi + 1); H.push({ h, c: caret() }); if (H.length > 80) H.shift(); hi = H.length - 1; };
  function toCaret(n) { const w = document.createTreeWalker(page, 4), s = getSelection(), r = document.createRange(); let t; while (t = w.nextNode()) { if (n <= t.length) { r.setStart(t, n); r.collapse(true); s.removeAllRanges(); s.addRange(r); return; } n -= t.length; } }
  function turn(d) { snap(); const n = hi + d; if (!H[n]) return; hi = n; page.innerHTML = clean(H[n].h); showPics(page); page.focus({ preventScroll: true }); toCaret(H[n].c); dirty = 1; count(); clearTimeout(t); t = setTimeout(save, 900); }
  // browsers put lists and tables inside paragraphs; lift them out so they save cleanly
  function tidy() {
    const s = getSelection(), a = s.anchorNode, o = s.anchorOffset; let did = 0;
    for (let k = 0; k < 6; k++) {
      const bad = [...page.querySelectorAll('p,h1,h2,h3')].filter(p => p.querySelector(':scope>ul,:scope>ol,:scope>table,:scope>p,:scope>div,:scope>h1,:scope>h2,:scope>h3,:scope>blockquote,:scope>hr')); if (!bad.length) break; did = 1;
      for (const p of bad) { let run = null; const out = []; for (const c of [...p.childNodes]) { if (/^(UL|OL|TABLE|P|DIV|H1|H2|H3|BLOCKQUOTE|HR)$/.test(c.tagName)) { run = null; out.push(c); } else { if (!run) out.push(run = el('p')); run.append(c); } } p.replaceWith(...out.filter(n => n.tagName !== 'P' || n.childNodes.length)); }
    }
    if (did && a && page.contains(a)) { try { s.collapse(a, o); } catch { } }
  }
  function putBlock(nodes, inline) { // a table, picture or line, on its own row after the current one
    back(); const at = range?.startContainer, host = (at?.nodeType === 1 ? at : at?.parentElement)?.closest('td,th,li');
    if (inline && host && page.contains(host)) { range.insertNode(nodes[0]); touched(); return; }
    let top = at; while (top && top !== page && top.parentNode !== page) top = top.parentNode; if (!top || top === page) top = page.lastChild; const next = el('p', {}, el('br'));
    if (top) { top.after(...nodes, next); if (top.tagName === 'P' && !top.textContent.trim() && !top.querySelector('img')) top.remove(); } else page.append(...nodes, next);
    getSelection().collapse(nodes[0].querySelector?.('th,td') || next, 0); touched(); snap();
  }
  function touched() { dirty = 1; count(); clearTimeout(ht); ht = setTimeout(snap, 450); clearTimeout(t); t = setTimeout(save, 900); }
  async function save() {
    clearTimeout(t); if (!id || !dirty) return; dirty = 0; const me = id, h = html(), tx = plain(page).slice(0, 3000);
    u = await Store.putContent(me, { h }, u); const it = Store.S.items.get(me); if (it && !it.gone) Store.put('items', { ...it, tx, cu: u, updated: Date.now() });
  }
  async function close() { if (!id) return; await save(); id = null; page.replaceChildren(); $('doc').hidden = true; $('lib').hidden = false; Store.reload(); }
  Store.on(w => { if (w !== 'items' || !id) return; const it = item(); if (!it || it.gone) { dirty = 0; return close(); } $('dTitle').textContent = it.title; if ((it.cu || 0) > u && !dirty && u) open(id); });
  addEventListener('visibilitychange', () => document.hidden && save()); addEventListener('pagehide', save);

  // editing
  page.addEventListener('input', touched);
  document.addEventListener('selectionchange', () => { const s = getSelection(); if (id && s.rangeCount && page.contains(s.anchorNode)) { range = s.getRangeAt(0).cloneRange(); marks(); } });
  const back = () => { page.focus({ preventScroll: true }); if (range) { const s = getSelection(); s.removeAllRanges(); s.addRange(range); } };
  const cmd = (c, v) => { back(); document.execCommand(c, false, v); tidy(); touched(); marks(); };
  const blocks = () => { back(); const L = [...page.querySelectorAll('p,h1,h2,h3,li,div,blockquote')].filter(b => range?.intersectsNode(b) && !b.querySelector('p,h1,h2,h3,li,div')); return L.length ? L : [page.firstElementChild].filter(Boolean); };
  page.addEventListener('pointerdown', e => { const l = e.target.closest?.('ul.chk>li'); if (!l) return; const r = l.getBoundingClientRect(), rtl = getComputedStyle(l).direction === 'rtl', d = rtl ? r.right - e.clientX : e.clientX - r.left; if (d >= -4 && d < 34) { e.preventDefault(); l.classList.toggle('done'); touched(); } });
  page.addEventListener('paste', async e => {
    e.preventDefault(); const F = [...e.clipboardData.files].filter(f => f.type.startsWith('image/')); if (F.length) return pics(F);
    const h = e.clipboardData.getData('text/html'), x = e.clipboardData.getData('text/plain'); if (!h) return cmd('insertText', x);
    const d = el('div'); d.innerHTML = clean(h, 1); await adopt(d); await showPics(d); cmd('insertHTML', d.innerHTML);
  });
  async function pics(F) { for (const f of F) try { const s = await Ink.shrink(f, 1600), b = await Store.addBlob(s.blob), g = el('img', { alt: '' }); g.dataset.b = b; g.src = await Store.blobURL(b); g.style.width = Math.min(100, Math.round(s.w / 6.4)) + '%'; putBlock([(range?.startContainer?.parentElement?.closest('td,th,li')) ? g : el('p', {}, g)], 1); } catch { toast(`ما قدرت أفتح «${f.name}» كصورة.`); } }
  function size(px) { back(); document.execCommand('fontSize', false, 7); page.querySelectorAll('font[size="7"],span').forEach(n => { if (n.size === '7' || /xxx-large/.test(n.style.fontSize)) { n.removeAttribute('size'); n.style.fontSize = px + 'px'; } }); touched(); }
  function check() { back(); document.execCommand('insertUnorderedList'); const n = getSelection().anchorNode, l = (n?.nodeType === 1 ? n : n?.parentElement)?.closest('ul'); l?.classList.add('chk'); tidy(); touched(); }
  function table() {
    let r = 4, c = 3; const b = el('div'), num = (n, v, f) => el('label', { style: 'display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px' }, n, el('input', { class: 'field', style: 'width:110px', type: 'number', min: 1, max: 40, value: v, oninput: e => f(Math.max(1, Math.min(40, +e.target.value || 1))) }));
    b.append(num('عدد الصفوف', r, v => r = v), num('عدد الأعمدة', c, v => c = Math.min(10, v)));
    dialog('جدول جديد', b, [{ t: 'أضيفيه', main: 1, f: () => { closeDlg(); const row = t => `<tr>${`<${t}><br></${t}>`.repeat(c)}</tr>`; const d = el('div'); d.innerHTML = `<table><tbody>${row('th')}${row('td').repeat(r - 1)}</tbody></table>`; putBlock([d.firstChild]); } }, { t: 'إلغاء' }], 1);
  }
  function tableMenu(cell) { // rows and columns of the table she is in
    const tr = cell.parentElement, tb = tr.closest('table'), i = cell.cellIndex, done = () => touched(); return [
      { t: 'صف تحت', i: 'down', f: () => { const n = tr.insertAdjacentElement('afterend', el('tr')); [...tr.cells].forEach(() => n.append(el('td', {}, el('br')))); done(); } }, { t: 'عمود يسار', i: 'plus', f: () => { [...tb.rows].forEach(r => r.cells[i]?.after(el(r.cells[i].tagName, {}, el('br')))); done(); } }, null,
      { t: 'مسح الصف', i: 'trash', f: () => { tb.rows.length > 1 ? tr.remove() : tb.remove(); done(); } }, { t: 'مسح العمود', i: 'trash', f: () => { [...tb.rows].forEach(r => r.cells[i]?.remove()); if (!tb.rows[0]?.cells.length) tb.remove(); done(); } }, { t: 'مسح الجدول', i: 'trash', bad: 1, f: () => { tb.remove(); done(); } }];
  }

  const INK = ['#22151c', '#b81f57', '#1f3f8f', '#2f7d4f', '#c9581b', '#7a4fa3', '#7c6c74'], MARK = ['#fff3a3', '#ffd3e2', '#cdf2c4', '#cde9ff', '#e6d6ff', '#ffffff'];
  function tools() {
    const hold = b => { b.onpointerdown = e => e.preventDefault(); return b; }, B = (k, n, f, c) => hold(el('button', { class: 'ic', title: n, 'aria-label': n, 'data-c': c, onclick: f }, ICON[k] ? icon(k) : el('span', { style: k === 'I' ? 'font-style:italic' : k === 'U' ? 'text-decoration:underline' : k === 'S' ? 'text-decoration:line-through' : 'font-weight:800' }, k)));
    const sel = (n, L, f, i) => { const s = el('select', { 'aria-label': n, id: i }, L.map(([v, t]) => el('option', { value: v }, t))); s.onchange = () => { f(s.value); if (i !== 'dstyle') s.selectedIndex = 0; }; return s; }, gap = () => el('span', { class: 'gap' });
    const pad = (L, c) => e => menu(e.currentTarget, el('div', { style: 'display:flex;flex-wrap:wrap;max-width:270px' }, L.map(v => hold(el('button', { class: 'sw', 'aria-label': 'لون ' + v, onclick: () => { closeMenu(); cmd(c, v); } }, el('i', { style: '--c:' + v }))))));
    $('dtools').replaceChildren(sel('نوع الفقرة', [['p', 'نص'], ['h1', 'عنوان كبير'], ['h2', 'عنوان'], ['h3', 'عنوان صغير'], ['blockquote', 'اقتباس']], v => cmd('formatBlock', v), 'dstyle'), sel('الخط', [['', 'الخط'], ...Ink.FONTS], v => v && cmd('fontName', v)), sel('الحجم', [['', 'الحجم'], ...[14, 16, 18, 20, 24, 28, 34, 44, 60].map(n => [n, ar(n)])], v => v && size(v)), gap(),
      B('B', 'عريض', () => cmd('bold'), 'bold'), B('I', 'مائل', () => cmd('italic'), 'italic'), B('U', 'خط تحته', () => cmd('underline'), 'underline'), B('S', 'مشطوب', () => cmd('strikeThrough'), 'strikeThrough'), B('pen', 'لون الكلام', pad(INK, 'foreColor')), B('hl', 'تظليل', pad(MARK, 'hiliteColor')), gap(),
      B('ar', 'يمين', () => cmd('justifyRight'), 'justifyRight'), B('ac', 'وسط', () => cmd('justifyCenter'), 'justifyCenter'), B('al', 'يسار', () => cmd('justifyLeft'), 'justifyLeft'), B('aj', 'ضبط', () => cmd('justifyFull'), 'justifyFull'), gap(),
      B('ul', 'نقاط', () => cmd('insertUnorderedList')), B('ol', 'أرقام', () => cmd('insertOrderedList')), B('chk', 'قائمة مهام', check), gap(), B('table', 'جدول', e => { const n = range?.startContainer, c = (n?.nodeType === 1 ? n : n?.parentElement)?.closest('td,th'); c && page.contains(c) ? menu(e.currentTarget, tableMenu(c)) : table(); }), B('image', 'صورة', async () => pics(await pickFiles('image/*', true))),
      hold(el('button', { class: 'chip', onclick: () => { const L = blocks(), l = L[0]?.dir === 'ltr' ? 'rtl' : 'ltr'; L.forEach(b => b.dir = l); touched(); } }, 'عربي / English')), hold(el('button', { class: 'chip', onclick: () => putBlock([el('hr')]) }, 'خط فاصل')));
  }
  function marks() { const L = $('dtools').querySelectorAll('[data-c]'); L.forEach(b => { let on = false; try { on = document.queryCommandState(b.dataset.c); } catch { } b.classList.toggle('on', on); }); const n = range?.startContainer, h = (n?.nodeType === 1 ? n : n?.parentElement)?.closest('h1,h2,h3,blockquote'); if ($('dstyle')) $('dstyle').value = h && page.contains(h) ? h.tagName.toLowerCase() : 'p'; }

  // lay the document out off screen at A4 width
  async function sheet(i) {
    const it = Store.S.items.get(i), r = await Store.getContent(i, it.cu || 0), s = el('div', { class: 'sheet', style: 'position:absolute;left:-3000px;top:0;width:794px;min-height:0;padding:0 76px', dir: 'rtl' }); s.innerHTML = clean(r?.d.h || ''); document.body.append(s);
    await showPics(s); await document.fonts.ready; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); await document.fonts.ready; return s;
  }
  async function toPDF(i) {
    await lib('pdf-lib.min.js'); const s = await sheet(i);
    try {
      const o = s.getBoundingClientRect(), D = [], solid = [], R = r => ({ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }), m = document.createElement('canvas').getContext('2d'), clear = /rgba\(\d+, \d+, \d+, 0\)|transparent/;
      const walk = n => {
        if (n.nodeType === 3) {
          const cs = getComputedStyle(n.parentElement), font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; m.font = font; const asc = m.measureText('أ').fontBoundingBoxAscent, line = new Set(); for (let e = n.parentElement; e !== s && e; e = e.parentElement) getComputedStyle(e).textDecorationLine.split(' ').forEach(v => line.add(v));
          const put = (a, b) => { const g = document.createRange(); g.setStart(n, a); g.setEnd(n, b); const q = [...g.getClientRects()].filter(r => r.width); if (!q.length) return; if (new Set(q.map(r => Math.round(r.top))).size > 1 && b - a > 1) { let k = a, top = null; for (let c = a; c < b; c++) { g.setStart(n, c); g.setEnd(n, c + 1); const y = Math.round(g.getBoundingClientRect().top); if (top !== null && y !== top) { put(k, c); k = c; } top = y; } if (k > a) put(k, b); return; } const l = Math.min(...q.map(r => r.left)), r = R({ left: l, top: q[0].top, width: Math.max(...q.map(r => r.right)) - l, height: q[0].height }), tx = n.data.slice(a, b), dir = cs.direction, col = cs.color; solid.push([r.y - 4, r.y + r.h + 4]); D.push([1, r.y, x => { x.font = font; x.fillStyle = col; x.direction = dir; x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.fillText(tx, r.x, r.y + asc); for (const [k, y] of [['underline', asc + 3], ['line-through', asc * .68]]) if (line.has(k)) x.fillRect(r.x, r.y + y, r.w, 1.3); }]); };
          for (const w of n.data.matchAll(/\S+/g)) put(w.index, w.index + w[0].length); return;
        }
        if (n.nodeType !== 1) return; const cs = getComputedStyle(n), r = R(n.getBoundingClientRect()), T = n.tagName;
        if (n !== s && !clear.test(cs.backgroundColor)) for (const q of cs.display === 'inline' ? [...n.getClientRects()].map(R) : [r]) D.push([0, q.y, x => { x.fillStyle = cs.backgroundColor; x.fillRect(q.x, q.y, q.w, q.h); }]);
        if (T === 'TD' || T === 'TH') D.push([1, r.y, x => { x.strokeStyle = '#cfa9b7'; x.lineWidth = 1; x.strokeRect(r.x, r.y, r.w, r.h); }]); if (T === 'TR' && r.h < 500) solid.push([r.y, r.y + r.h]); if (T === 'HR') D.push([1, r.y, x => { x.fillStyle = '#e8b9c7'; x.fillRect(r.x, r.y, r.w, 2); }]);
        if (T === 'IMG' && n.naturalWidth) { solid.push([r.y, r.y + r.h]); D.push([1, r.y, x => x.drawImage(n, r.x, r.y, r.w, r.h)]); }
        if (T === 'LI') { const rtl = cs.direction === 'rtl', fs = parseFloat(cs.fontSize), cy = r.y + parseFloat(cs.lineHeight) / 2 || r.y + fs * .9, L = n.parentElement; if (L.classList.contains('chk')) D.push([1, r.y, x => { const bx = rtl ? r.x + r.w - 24 : r.x + 2, d = n.classList.contains('done'); x.lineWidth = 2; x.strokeStyle = x.fillStyle = '#b81f57'; x.beginPath(); x.rect(bx, cy - 10, 20, 20); d ? x.fill() : x.stroke(); if (d) { x.strokeStyle = '#fff'; x.lineWidth = 3; x.beginPath(); x.moveTo(bx + 4, cy); x.lineTo(bx + 9, cy + 5); x.lineTo(bx + 16, cy - 5); x.stroke(); } }]); else D.push([1, r.y, x => { x.fillStyle = cs.color; const bx = rtl ? r.x + r.w + 14 : r.x - 14; if (L.tagName === 'UL') { x.beginPath(); x.arc(bx, cy, fs * .15, 0, 7); x.fill(); } else { x.font = `${cs.fontSize} ${cs.fontFamily}`; x.direction = cs.direction; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText([...L.children].indexOf(n) + 1 + '.', bx, cy); } }]); }
        n.childNodes.forEach(walk);
      };
      walk(s);
      const top = 64, use = 1123 - 2 * top, H = Math.max(10, o.height), cuts = [0]; while (cuts[cuts.length - 1] + use < H) { const a = cuts[cuts.length - 1]; let c = a + use; for (let k = 0; k < 30; k++) { const hit = solid.filter(([p, q]) => p < c - .5 && q > c + .5 && q - p < use); if (!hit.length) break; c = Math.min(...hit.map(h => h[0])); } cuts.push(c <= a + 40 ? a + use : c); } cuts.push(H + 1);
      const out = await PDFLib.PDFDocument.create(); out.setTitle(Store.S.items.get(i).title); D.sort((a, b) => a[0] - b[0]); const K = 2.3;
      for (let p = 0; p < cuts.length - 1; p++) { const c = document.createElement('canvas'); c.width = 794 * K; c.height = 1123 * K; const x = c.getContext('2d'); x.scale(K, K); x.fillStyle = '#fff'; x.fillRect(0, 0, 794, 1123); x.beginPath(); x.rect(0, top - 4, 794, cuts[p + 1] - cuts[p] + 4); x.clip(); x.translate(0, top - cuts[p]); for (const [, y, f] of D) if (y < cuts[p + 1] + 5) f(x); const g = await out.embedJpg(await (await Ink.toBlob(c, 'image/jpeg', .92)).arrayBuffer()); out.addPage([595.28, 841.89]).drawImage(g, { x: 0, y: 0, width: 595.28, height: 841.89 }); c.width = 0; }
      return new Blob([await out.save()], { type: 'application/pdf' });
    } finally { s.remove(); }
  }
  async function toWord(i) {
    await lib('docx.js'); const X = docx, s = await sheet(i), hex = c => { const m = c.match(/[\d.]+/g); return !m || m[3] === '0' ? null : m.slice(0, 3).map(v => (+v).toString(16).padStart(2, '0')).join(''); };
    try {
      const runs = async (n, o = {}) => {
        const L = []; for (const c of n.childNodes) {
          if (c.nodeType === 3) { if (!c.data) continue; const cs = getComputedStyle(c.parentElement); let bg = null; for (let e = c.parentElement; e && e !== s && /^(SPAN|FONT|B|I|U|A|STRONG|EM)$/.test(e.tagName) && !bg; e = e.parentElement) bg = hex(getComputedStyle(e).backgroundColor); L.push(new X.TextRun({ text: c.data.replace(/\s+/g, ' '), bold: +cs.fontWeight >= 600, italics: cs.fontStyle === 'italic', underline: c.parentElement.closest('u,[style*="underline"]') ? {} : undefined, strike: !!c.parentElement.closest('s,strike,del,.done,[style*="line-through"]'), color: hex(cs.color) || '000000', size: Math.round(parseFloat(cs.fontSize) * 1.5), font: cs.fontFamily.split(',')[0].replace(/"/g, ''), rightToLeft: Ink.isAr(c.data), shading: bg ? { type: X.ShadingType.CLEAR, fill: bg, color: 'auto' } : undefined })); }
          else if (c.tagName === 'BR') { if (c.nextSibling) L.push(new X.TextRun({ break: 1 })); }
          else if (c.tagName === 'IMG' && c.naturalWidth) { const r = c.getBoundingClientRect(), k = document.createElement('canvas'); k.width = c.naturalWidth; k.height = c.naturalHeight; k.getContext('2d').drawImage(c, 0, 0); L.push(new X.ImageRun({ data: await (await Ink.toBlob(k)).arrayBuffer(), transformation: { width: Math.round(Math.min(600, r.width)), height: Math.round(r.height * Math.min(1, 600 / r.width)) } })); }
          else if (c.nodeType === 1 && !/^(UL|OL|TABLE)$/.test(c.tagName)) L.push(...await runs(c));
        } return L;
      };
      const para = async (n, x = {}) => { const cs = getComputedStyle(n), rtl = cs.direction === 'rtl', a = cs.textAlign, kids = await runs(n); if (x.pre) kids.unshift(new X.TextRun({ text: x.pre })); delete x.pre; return new X.Paragraph({ children: kids, bidirectional: rtl, alignment: a === 'center' ? X.AlignmentType.CENTER : a === 'justify' ? X.AlignmentType.JUSTIFIED : (a === 'left' && rtl) || (a === 'right' && !rtl) ? X.AlignmentType.RIGHT : undefined, spacing: { after: 120, line: 300 }, heading: { H1: X.HeadingLevel.HEADING_1, H2: X.HeadingLevel.HEADING_2, H3: X.HeadingLevel.HEADING_3 }[n.tagName], ...x }); };
      const walk = async root => {
        const L = []; for (const n of root.childNodes) {
          if (n.nodeType === 3) { if (n.data.trim()) { const p = el('p'); n.replaceWith(p); p.append(n); L.push(await para(p)); } continue; } if (n.nodeType !== 1) continue;
          if (/^(UL|OL)$/.test(n.tagName)) { for (const li of n.children) { L.push(await para(li, n.classList.contains('chk') ? { pre: li.classList.contains('done') ? '☑ ' : '☐ ' } : n.tagName === 'UL' ? { bullet: { level: 0 } } : { numbering: { reference: 'n', level: 0 } })); for (const sub of li.querySelectorAll(':scope>ul,:scope>ol')) L.push(...await walk({ childNodes: [sub] })); } }
          else if (n.tagName === 'TABLE') { const rows = []; for (const r of n.rows) { const cells = []; for (const c of r.cells) cells.push(new X.TableCell({ children: [await para(c)], columnSpan: c.colSpan, rowSpan: c.rowSpan, shading: c.tagName === 'TH' ? { type: X.ShadingType.CLEAR, fill: 'fbe3ea', color: 'auto' } : undefined, margins: { top: 60, bottom: 60, left: 100, right: 100 } })); if (cells.length) rows.push(new X.TableRow({ children: cells })); } if (rows.length) L.push(new X.Table({ rows, visuallyRightToLeft: true, width: { size: 100, type: X.WidthType.PERCENTAGE } }), new X.Paragraph({})); }
          else if (n.tagName === 'HR') L.push(new X.Paragraph({ border: { bottom: { style: X.BorderStyle.SINGLE, size: 8, color: 'e8b9c7', space: 4 } } }));
          else if (n.querySelector(':scope>p,:scope>div,:scope>ul,:scope>ol,:scope>table,:scope>h1,:scope>h2,:scope>h3')) L.push(...await walk(n)); else L.push(await para(n));
        } return L;
      };
      const kids = await walk(s), d = new X.Document({ title: Store.S.items.get(i).title, creator: '', numbering: { config: [{ reference: 'n', levels: [{ level: 0, format: X.LevelFormat.DECIMAL, text: '%1.', alignment: X.AlignmentType.START, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] }] }, sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1000, bottom: 1000, left: 1130, right: 1130 } } }, children: kids.length ? kids : [new X.Paragraph({})] }] });
      return await X.Packer.toBlob(d);
    } finally { s.remove(); }
  }
  // text brought in from Word or a text file
  async function create(title, h, folder) {
    const d = el('div'); d.innerHTML = clean(h, 1); await adopt(d); d.querySelectorAll('img').forEach(i => i.removeAttribute('src')); const i = uid('d'), cu = await Store.putContent(i, { h: d.innerHTML || '<p><br></p>' });
    d.querySelectorAll('p,h1,h2,h3,li,td,th').forEach(b => b.append(' ')); Store.put('items', { id: i, kind: 'doc', title, folder: folder || null, cu, tx: plain(d).slice(0, 3000), created: Date.now(), updated: Date.now() }); return i;
  }

  $('dBack').onclick = close; $('dUndo').onclick = () => turn(-1); $('dRedo').onclick = () => turn(1);
  page.addEventListener('beforeinput', e => { if (/^history/.test(e.inputType)) { e.preventDefault(); turn(e.inputType === 'historyUndo' ? -1 : 1); } });
  page.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyZ' || e.code === 'KeyY')) { e.preventDefault(); turn(e.code === 'KeyY' || e.shiftKey ? 1 : -1); } });
  $('dTitle').onclick = async () => { const t = await askText('اسم المستند', item().title); if (t) Store.put('items', { ...item(), title: t }); };
  $('dMore').onclick = e => menu(e.currentTarget, [{ t: 'نزّليه PDF', i: 'export', f: async () => { await save(); saveDoc(id, 'pdf'); } }, { t: 'نزّليه Word', i: 'export', f: async () => { await save(); saveDoc(id, 'docx'); } }]);
  async function saveDoc(i, k) { toast('أجهز الملف…', 0); try { offerFile(cleanName(Store.S.items.get(i).title) + '.' + k, await (k === 'pdf' ? toPDF(i) : toWord(i))); } catch (e) { console.error(e); toast('ما ضبط الملف. جربي مرة ثانية.'); } }
  return { open, close, save, create, toPDF, toWord, saveDoc, get id() { return id; } };
})();
