// The shelf: folders, covers, bringing files in, taking them out, backup.
'use strict';
const S = Store.S, live = m => [...m.values()].filter(x => !x.gone);
const L = { tab: 'all', folder: null, q: '', sort: 'updated', sel: null };
try { L.sort = localStorage.dafSort || 'updated'; } catch { }
const SORTS = { updated: 'الأحدث', title: 'الاسم', created: 'تاريخ الإضافة' };
const kids = f => live(S.folders).filter(x => (x.parent || null) === f && !x.trash).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
const when = t => { const d = new Date(t), n = new Date(); return d.toDateString() === n.toDateString() ? 'اليوم ' + d.toLocaleTimeString('ar-KW', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('ar-KW', { day: 'numeric', month: 'long', ...(d.getFullYear() !== n.getFullYear() && { year: 'numeric' }) }); };
const norm = s => (s || '').toLowerCase().replace(/[\u064b-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
const FILE_EXT = t => (/\.([a-z0-9]{1,10})$/i.exec(t || '')?.[1] || 'ملف').toUpperCase();

function shown() {
  let I = live(S.items); const q = norm(L.q);
  if (L.tab === 'trash') I = I.filter(i => i.trash); else { I = I.filter(i => !i.trash); if (q) I = I.filter(i => norm(i.title).includes(q) || norm(i.tx).includes(q)); else if (L.tab === 'fav') I = I.filter(i => i.fav); else I = I.filter(i => (i.folder || null) === L.folder); }
  return I.sort((a, b) => L.sort === 'title' ? a.title.localeCompare(b.title, 'ar') : (b[L.sort] || 0) - (a[L.sort] || 0));
}
function render() {
  if ($('lib').hidden) return;
  if (L.folder && (!S.folders.get(L.folder) || S.folders.get(L.folder).gone)) L.folder = null;
  $('tabs').replaceChildren(...[['all', 'الكل'], ['fav', 'المفضلة'], ['trash', 'السلة']].map(([k, n]) => el('button', { role: 'tab', 'aria-selected': String(L.tab === k), onclick: () => { L.tab = k; L.folder = null; L.sel = null; render(); } }, n)));
  const path = []; for (let f = L.folder; f; f = S.folders.get(f)?.parent) path.unshift(f);
  $('crumbs').replaceChildren(...(L.tab === 'all' && path.length ? [el('button', { onclick: () => { L.folder = null; render(); } }, 'دفاتري'), ...path.flatMap((f, i) => ['‹', i === path.length - 1 ? el('span', { style: 'padding:0 6px' }, S.folders.get(f).name) : el('button', { onclick: () => { L.folder = f; render(); } }, S.folders.get(f).name)])] : []));
  $('bSort').textContent = SORTS[L.sort]; $('bSel').textContent = L.sel ? 'خلصت' : 'تحديد'; $('bSel').classList.toggle('on', !!L.sel);
  const I = shown(), F = L.tab === 'all' && !L.q ? kids(L.folder) : L.q && L.tab === 'all' ? live(S.folders).filter(f => norm(f.name).includes(norm(L.q))) : [], g = $('grid'), none = !I.length && !F.length && !(L.tab === 'fav' && live(S.items).some(i => !i.trash && i.pages?.some(p => p.bk)));
  const BK = L.tab === 'fav' && !L.sel ? live(S.items).filter(i => i.kind === 'note' && !i.trash).flatMap(i => i.pages.map((p, n) => [i, p, n]).filter(([, p]) => p.bk)) : [];
  g.replaceChildren(...F.map(folderCard), ...I.map(itemCard), ...(BK.length ? [el('h2', { class: 'sec' }, 'صفحات عليها بوك مارك'), ...BK.map(markCard)] : []));
  if (none) g.append(L.tab === 'all' && !L.q && !L.folder ? (S.cloud === 'wait' ? el('p', { class: 'quiet' }, 'لحظة، أجيب دفاترج…') : window.claude && S.cloud === 'slow' ? el('p', { class: 'quiet' }, 'دفاترج محفوظة بحسابج في Claude. إذا طالع لج زر Sign in، سجلي دخولج عشان تطلع لج. ولو انتي مسجلة، تأكدي من النت.') : welcome()) : el('p', { class: 'quiet' }, L.q ? `ما لقيت شي باسم «${L.q}».` : L.tab === 'trash' ? 'السلة فاضية.' : L.tab === 'fav' ? 'المفضلة فاضية. اختاري «للمفضلة» من قائمة أي دفتر، أو حطي بوك مارك على أي صفحة.' : 'الفولدر فاضي. ضيفي فيه من زر جديد.'));
  const b = $('selbar'); b.hidden = !L.sel; if (L.sel) b.replaceChildren(el('b', {}, L.sel.size ? `محدد ${ar(L.sel.size)}` : 'اضغطي على اللي تبينه'), ...(L.sel.size ? L.tab === 'trash' ? [el('button', { onclick: () => bulk(i => Store.put('items', { ...i, trash: 0 })) }, 'رجعيهم'), el('button', { onclick: async () => { if (await ask('تمسحينهم نهائي؟', 'ما راح يرجعون بعدها.', 'امسحيهم')) bulk(Store.purge); } }, 'مسح نهائي')] : [el('button', { onclick: () => moveDlg([...L.sel]) }, 'نقل'), el('button', { onclick: () => zipOut([...L.sel].map(i => S.items.get(i)), 'دفاتري') }, 'تنزيل'), el('button', { onclick: () => bulk(i => Store.put('items', { ...i, trash: Date.now() })) }, 'للسلة')] : []));
  syncNote();
}
const bulk = f => { const ids = [...L.sel]; L.sel = null; ids.forEach(i => f(S.items.get(i))); render(); };
async function syncNote() {
  const e = $('sync'), n = S.cloud === 'on' ? await Store.pend() : 0;
  const t = S.note || (window.claude && S.cloud === 'none' ? 'اللي تسوينه هني ينحفظ على هالجهاز بس.' : S.cloud === 'lost' ? 'انقطعت المزامنة. تعديلاتج محفوظة على هالجهاز، وحدثي الصفحة عشان ترجع.' : S.memory && S.cloud !== 'on' && S.cloud !== 'wait' ? 'المتصفح مو سامح بالحفظ على الجهاز، فاللي تسوينه الحين يروح إذا سكرتي الصفحة.' : n > 3 ? `قاعدة أحفظ نسخة بحسابج، باقي ${ar(n)}.` : '');
  e.textContent = t; e.hidden = !t;
}
function welcome() {
  const demo = coverEl({ title: 'أول دفتر لي', cover: { c: COVERS[0], p: 'shelf' } });
  return el('div', { id: 'none' }, el('div', {}, demo), el('div', {}, el('h2', {}, 'رفّج فاضي، عبّيه'), el('p', {}, 'سوي دفتر بكفر من اختيارج، ولا جيبي ملفاتج من الآيباد: PDF وWord وصور وأي ملف ثاني.'), el('div', { class: 'row' }, el('button', { class: 'main', onclick: newNote }, icon('book'), 'دفتر جديد'), el('button', { class: 'soft', onclick: () => bring() }, 'جيبي ملفاتج'), el('button', { class: 'soft', onclick: newDoc }, 'مستند مكتوب'))));
}
function folderCard(f) {
  const n = live(S.items).filter(i => i.folder === f.id && !i.trash).length + kids(f.id).length, w = el('div', { class: 'fold', style: '--c:' + f.c });
  w.innerHTML = '<svg viewBox="0 0 160 130" aria-hidden="true"><path d="M8 22a10 10 0 0110-10h38a10 10 0 018 4l7 10h71a10 10 0 0110 10v74a10 10 0 01-10 10H18a10 10 0 01-10-10z" fill="var(--c)"/><path d="M8 22a10 10 0 0110-10h38a10 10 0 018 4l7 10h71a10 10 0 0110 10v74a10 10 0 01-10 10H18a10 10 0 01-10-10z" fill="#000" opacity=".16"/><rect x="22" y="30" width="116" height="60" rx="4" fill="#fff"/><path d="M8 52a10 10 0 0110-10h124a10 10 0 0110 10v58a10 10 0 01-10 10H18a10 10 0 01-10-10z" fill="var(--c)"/><path d="M12 46h136" stroke="#fff" stroke-width="1.500" opacity=".5"/></svg>';
  return el('div', { class: 'it' }, el('button', { class: 'open', 'aria-label': 'فولدر ' + f.name, onclick: () => { if (L.sel) return; L.folder = f.id; L.q = $('q').value = ''; L.tab = 'all'; render(); $('lib').scrollTop = 0; } }, w), cap(f.name, n ? `${ar(n)} بالداخل` : 'فاضي', e => menu(e.currentTarget, [
    { t: 'الاسم واللون', i: 'edit', f: () => folderDlg(f) }, { t: 'نقل', i: 'move', f: () => moveDlg([], f) }, { t: 'نزّلي كل اللي فيه', i: 'export', f: () => zipOut(under(f.id), f.name) }, null,
    { t: 'مسح الفولدر', i: 'trash', bad: 1, f: async () => { if (!await ask(`تمسحين فولدر «${f.name}»؟`, 'اللي داخله ينتقل للسلة، وتقدرين ترجعينه منها.', 'امسحيه')) return; const I = under(f.id), D = []; (function d(x) { D.push(x); kids(x).forEach(k => d(k.id)); })(f.id); I.forEach(i => Store.put('items', { ...i, trash: Date.now(), folder: null })); D.forEach(x => Store.put('folders', { id: x, gone: 1 })); } }])));
}
const under = f => [...live(S.items).filter(i => i.folder === f && !i.trash), ...kids(f).flatMap(k => under(k.id))];
const cap = (t, s, m) => el('div', { class: 'cap' }, el('div', {}, el('b', { dir: 'auto' }, t), el('small', {}, s)), el('button', { class: 'ic', 'aria-label': 'خيارات ' + t, onclick: m }, icon('dots')));
function itemCard(i) {
  const face = i.kind === 'note' ? coverEl(i) : i.kind === 'doc' ? el('div', { class: 'paper', dir: 'auto' }, el('b', {}, i.title), (i.tx || '').slice(0, 320)) : el('div', { class: 'paper', style: 'display:grid;place-items:center' }, el('div', { style: 'text-align:center' }, el('b', { style: 'font-size:30px' }, FILE_EXT(i.name)), i.name));
  const st = i.fav && el('span', { class: 'fav' }); if (st) st.innerHTML = '<svg viewBox="0 0 22 34" fill="currentColor" aria-hidden="true"><path d="M0 0h22v34l-11-9-11 9z"/></svg>';
  return el('div', { class: 'it' + (L.sel?.has(i.id) ? ' picked' : '') }, st, el('button', { class: 'open', 'aria-label': i.title, onclick: () => { if (L.sel) { L.sel.has(i.id) ? L.sel.delete(i.id) : L.sel.add(i.id); return render(); } if (i.trash) return toast('رجعيه من السلة أول عشان تفتحينه.'); openItem(i.id); } }, face), cap(i.title, when(i.updated) + (i.kind === 'note' ? ` · ${i.pages.length === 1 ? 'صفحة' : i.pages.length === 2 ? 'صفحتين' : ar(i.pages.length) + (i.pages.length < 11 ? ' صفحات' : ' صفحة')}` : ''), e => menu(e.currentTarget, itemMenu(i))));
}
function markCard([i, p, n]) { // a bookmarked page, opened straight from the shelf
  const c = el('canvas', { width: Math.round(p.w * .32), height: Math.round(p.h * .32) });
  Store.getContent(p.id, p.u || 0).then(r => Ink.pageCanvas(p, r?.d.items || [], .32)).then(k => { c.width = k.width; c.height = k.height; c.getContext('2d').drawImage(k, 0, 0); }).catch(() => { });
  return el('div', { class: 'it' }, el('button', { class: 'open', 'aria-label': `${i.title} صفحة ${ar(n + 1)}`, onclick: () => Ed.open(i.id, n) }, el('div', { class: 'leaf' }, c)), el('div', { class: 'cap' }, el('div', {}, el('b', { dir: 'auto' }, i.title), el('small', {}, `صفحة ${ar(n + 1)}`))));
}
const openItem = i => { const k = S.items.get(i)?.kind; k === 'note' ? Ed.open(i) : k === 'doc' ? Doc.open(i) : k === 'file' && fileDlg(S.items.get(i)); };
const itemMenu = i => i.trash ? [{ t: 'رجعيه', i: 'back2', f: () => Store.put('items', { ...i, trash: 0 }) }, { t: 'مسح نهائي', i: 'trash', bad: 1, f: async () => { if (await ask(`تمسحين «${i.title}» نهائي؟`, 'ما راح يرجع بعدها.', 'امسحيه')) Store.purge(i); } }] : [
  { t: 'فتح', i: 'book', f: () => openItem(i.id) }, i.kind === 'note' && { t: 'الكفر', i: 'cover', f: () => coverDlg(i) }, { t: 'تغيير الاسم', i: 'edit', f: async () => { const t = await askText('الاسم الجديد', i.title); if (t) Store.put('items', { ...S.items.get(i.id), title: t }); } }, { t: i.fav ? 'شيليه من المفضلة' : 'للمفضلة', i: 'star', f: () => Store.put('items', { ...i, fav: i.fav ? 0 : 1 }) }, { t: 'نقل لفولدر', i: 'move', f: () => moveDlg([i.id]) }, i.kind !== 'file' && { t: 'نسخة ثانية', i: 'copy', f: () => copyItem(i) },
  ...(i.kind === 'doc' ? [{ t: 'نزّليه PDF', i: 'export', f: () => Doc.saveDoc(i.id, 'pdf') }, { t: 'نزّليه Word', i: 'export', f: () => Doc.saveDoc(i.id, 'docx') }] : [{ t: i.kind === 'note' ? 'نزّليه PDF' : 'نزّلي الملف', i: 'export', f: () => exportItem(i) }]), null, { t: 'للسلة', i: 'trash', bad: 1, f: () => { Store.put('items', { ...i, trash: Date.now() }); toast('انتقل للسلة.'); } }];
async function copyItem(i) {
  const n = { ...JSON.parse(JSON.stringify(i)), id: uid(i.kind[0]), title: i.title + ' (نسخة)', created: Date.now(), updated: Date.now(), fav: 0 }; toast('أنسخه…', 0);
  try { if (i.kind === 'doc') { const c = await Store.getContent(i.id, i.cu || 0); n.cu = await Store.putContent(n.id, c?.d || { h: '' }); } else for (const p of n.pages) { const c = await Store.getContent(p.id, p.u || 0); p.id = uid('p'); p.u = c ? await Store.putContent(p.id, c.d) : 0; } Store.put('items', n); toast('صارت عندج نسخة ثانية.'); } catch { toast('ما قدرت أنسخه. تأكدي من النت.'); }
}

// covers and paper
function coverForm(c, title, change) {
  const w = el('div'), sw = (on, cls, st, lab, f) => el('button', { type: 'button', class: cls + (on ? ' on' : ''), style: st, title: lab, 'aria-label': lab, 'aria-pressed': on, onclick: f }), set = o => { Object.assign(c, o); draw(); change(); };
  const draw = () => w.replaceChildren(el('h3', {}, 'لون الكفر'), el('div', { class: 'pick' }, COVERS.map(k => sw(!c.img && c.c === k, 'c', '--c:' + k, 'لون الكفر ' + k, () => set({ c: k, img: null }))), el('label', { class: 'sw pick', style: 'width:42px' }, el('i', { style: 'width:34px;height:34px' }), el('input', { type: 'color', value: c.c, 'aria-label': 'لون من اختيارج', onchange: e => set({ c: e.target.value, img: null }) }))),
    el('h3', {}, 'النقشة'), el('div', { class: 'pick' }, Object.keys(PATS).map(k => sw(!c.img && (c.p || 'plain') === k, 'pt', patCSS({ c: c.c, p: k }), PATS[k][0], () => set({ p: k, img: null })))),
    el('div', { class: 'foot', style: 'margin-top:16px' }, el('button', { class: 'soft', onclick: async () => { const [f] = await pickFiles('image/*'); if (!f) return; try { const s = await Ink.shrink(f, 1000); set({ img: await Store.addBlob(s.blob) }); } catch { toast('ما قدرت أفتح هالصورة.'); } } }, c.img ? 'صورة ثانية' : 'صورة من عندج'), el('button', { class: 'soft' + (c.nl ? '' : ' on'), 'aria-pressed': !c.nl, onclick: () => set({ nl: c.nl ? 0 : 1 }) }, 'الاسم على الكفر')));
  draw(); return w;
}
function coverDlg(i) {
  const c = { ...i.cover }, pv = el('div'), show = () => pv.replaceChildren(coverEl({ title: i.title, cover: c })); show();
  dialog('كفر الدفتر', el('div', { class: 'two' }, pv, coverForm(c, i.title, show)), [{ t: 'حفظ', main: 1, f: () => { closeDlg(); Store.put('items', { ...S.items.get(i.id), cover: c }); } }, { t: 'إلغاء' }]);
}
function paperPick(t, c, land, f) {
  const w = land ? Ink.H0 : Ink.W0, h = land ? Ink.W0 : Ink.H0;
  return [el('div', { class: 'pick' }, Ink.PAPERS.map(([k, n]) => el('button', { class: 'c' + (c === k ? ' on' : ''), style: `--c:${k};box-shadow:0 0 0 1px #0003 inset`, title: n, 'aria-label': 'ورق ' + n, onclick: () => f(t, k) }))), el('div', { class: 'pick', style: 'margin-top:14px' }, Ink.TPL.map(([k, n]) => { const v = el('canvas', { width: 168, height: Math.round(168 * h / w) }), x = v.getContext('2d'); x.scale(168 / w, 168 / w); Ink.paper(x, k, w, h, c, 4); return el('button', { class: 'tp' + (t === k ? ' on' : ''), onclick: () => f(k, c) }, v, n); }))];
}
function newNote() {
  const n = live(S.items).length, c = { c: COVERS[n % 7], p: ['shelf', 'plain', 'flower', 'check', 'star', 'dots', 'stripe'][n % 7] }; let t = 'ruled', col = '#ffffff', land = false;
  const name = el('input', { class: 'field', id: 'nname', placeholder: 'اسم الدفتر', 'aria-label': 'اسم الدفتر' }), pv = el('div'), show = () => pv.replaceChildren(coverEl({ title: name.value.trim() || 'دفتر جديد', cover: c })), box = el('div'); name.oninput = show; show();
  const draw = () => box.replaceChildren(el('h3', {}, 'الورق'), ...paperPick(t, col, land, (a, b) => { t = a; col = b; draw(); }), el('div', { class: 'foot', style: 'margin-top:14px' }, el('button', { class: 'soft' + (land ? '' : ' on'), onclick: () => { land = false; draw(); } }, 'بالطول'), el('button', { class: 'soft' + (land ? ' on' : ''), onclick: () => { land = true; draw(); } }, 'بالعرض'))); draw();
  dialog('دفتر جديد', [el('div', { class: 'two' }, pv, el('div', {}, name, coverForm(c, '', show))), box], [{ t: 'سوي الدفتر', main: 1, f: () => { closeDlg(); const id = uid('n'); Store.put('items', { id, kind: 'note', title: name.value.trim() || 'دفتر جديد', folder: L.folder, cover: c, pages: [{ id: uid('p'), t, c: col, w: land ? Ink.H0 : Ink.W0, h: land ? Ink.W0 : Ink.H0 }], created: Date.now(), updated: Date.now() }); Ed.open(id); } }, { t: 'إلغاء' }]);
}
const newDoc = async () => { const t = await askText('مستند جديد', '', 'سويه', 'اسم المستند'); if (t !== null) Doc.open(await Doc.create(t || 'مستند جديد', '<p><br></p>', L.folder)); };

// folders
function folderDlg(f) {
  let c = f?.c || COVERS[live(S.folders).length % 7]; const i = el('input', { class: 'field', id: 'fname', value: f?.name || '', placeholder: 'اسم الفولدر', 'aria-label': 'اسم الفولدر' }), p = el('div', { class: 'pick', style: 'margin-top:16px' }), draw = () => p.replaceChildren(...COVERS.map(k => el('button', { class: 'c' + (k === c ? ' on' : ''), style: '--c:' + k, 'aria-label': 'لون ' + k, onclick: () => { c = k; draw(); } }))); draw();
  const go = () => { const n = i.value.trim(); if (!n) return i.focus(); closeDlg(); Store.put('folders', f ? { ...S.folders.get(f.id), name: n, c } : { id: uid('f'), name: n, c, parent: L.folder }); }; i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
  dialog(f ? 'الفولدر' : 'فولدر جديد', [i, p], [{ t: 'حفظ', main: 1, f: go }, { t: 'إلغاء' }], 1); i.focus();
}
function moveDlg(ids, fold) {
  let to = fold ? fold.parent || null : S.items.get(ids[0])?.folder || null; const box = el('div', { class: 'tree' });
  const row = (f, n, d) => el('button', { class: to === f ? 'on' : '', style: `padding-inline-start:${12 + d * 22}px`, onclick: () => { to = f; draw(); } }, icon('folder', 22), n), tree = (f, d) => kids(f).filter(k => k.id !== fold?.id).flatMap(k => [row(k.id, k.name, d), ...tree(k.id, d + 1)]), draw = () => box.replaceChildren(row(null, 'دفاتري', 0), ...tree(null, 1)); draw();
  dialog('وين تنقلينه؟', box, [{ t: 'انقليه هني', main: 1, f: () => { closeDlg(); L.sel = null; if (fold) Store.put('folders', { ...S.folders.get(fold.id), parent: to }); ids.forEach(i => Store.put('items', { ...S.items.get(i), folder: to })); render(); } }, { t: 'إلغاء' }], 1);
}

// bringing files in: anything at all
const base = n => n.replace(/\.[^.]+$/, '');
async function bring(F) {
  F ||= await pickFiles('', true); if (!F.length) return; const pics = [], done = []; let last = null, tip = '';
  for (const [k, f] of F.entries()) {
    const x = (/\.([^.]+)$/.exec(f.name)?.[1] || '').toLowerCase(); toast(F.length > 1 ? `أفتح ${ar(k + 1)} من ${ar(F.length)}: ${f.name}` : `أفتح ${f.name}…`, 0);
    try {
      if (x === 'pdf' || f.type === 'application/pdf') {
        const b = await Store.addBlob(f, 'application/pdf'), pages = await Ink.pdfPages(b), cv = await Ink.pdfDraw(pages[0], .7), img = await Store.addBlob(await Ink.toBlob(cv, 'image/jpeg', .85)); last = uid('n');
        Store.put('items', { id: last, kind: 'note', title: base(f.name), folder: L.folder, cover: { c: COVERS[0], p: 'plain', img, nl: 1 }, pages, created: Date.now(), updated: Date.now() }); done.push(f.name);
      } else if (/^(png|jpe?g|webp|gif|heic|heif|bmp|avif)$/.test(x) || f.type.startsWith('image/')) pics.push(f);
      else if (x === 'docx') { await lib('mammoth.browser.min.js'); const r = await mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() }); last = await Doc.create(base(f.name), r.value, L.folder); done.push(f.name); }
      else if (/^(txt|md|text|html?)$/.test(x)) { const t = await f.text(), h = /^html?$/.test(x) ? t : t.split(/\r?\n/).map(l => { const p = el(/^# /.test(l) ? 'h1' : /^##+ /.test(l) ? 'h2' : 'p'); p.textContent = x === 'md' ? l.replace(/^#+ /, '') : l; return p.outerHTML; }).join(''); last = await Doc.create(base(f.name), h, L.folder); done.push(f.name); }
      else if (x === 'zip' && await isBackup(f)) { await bringBack(f); return; }
      else await keepFile(f), done.push(f.name), tip = /^(goodnotes|pages|pptx?|key|doc)$/.test(x) ? `«${f.name}» انحفظ عندج. عشان تكتبين عليه، صدّريه PDF من برنامجه وجيبيه هني.` : '';
    } catch (e) { console.error(e); try { await keepFile(f); done.push(f.name); tip = e?.name === 'PasswordException' ? `«${f.name}» عليه كلمة سر، فحفظته مثل ما هو. شيلي كلمة السر وجيبيه عشان تكتبين عليه.` : `ما قدرت أفتح «${f.name}» للكتابة، فحفظته مثل ما هو.`; } catch { tip = `ما قدرت أحفظ «${f.name}».`; } }
  }
  if (pics.length) {
    const pages = []; let first; for (const f of pics) try { const s = await Ink.shrink(f), b = await Store.addBlob(s.blob), land = s.w > s.h, w = land ? Ink.H0 : Ink.W0, h = Ink.r2(w * s.h / s.w), p = { id: uid('p'), t: 'blank', c: '#ffffff', w, h }; first ||= b; p.u = await Store.putContent(p.id, { items: [{ t: 'i', id: uid('i'), b, x: 0, y: 0, w, h }] }); pages.push(p); } catch { try { await keepFile(f); done.push(f.name); } catch { } tip = `«${f.name}» ما ينفتح كصورة، فحفظته كملف.`; }
    if (pages.length) { last = uid('n'); Store.put('items', { id: last, kind: 'note', title: base(pics[0].name), folder: L.folder, cover: { c: COVERS[0], p: 'plain', img: first, nl: 1 }, pages, created: Date.now(), updated: Date.now() }); done.push(pics[0].name); }
  }
  toast(tip || (done.length === 1 ? 'صار عندج بالرف.' : `انضافت ${ar(done.length)} ملفات.`), tip ? 8000 : 3000); render(); if (F.length === 1 && last && !tip) openItem(last);
}
async function keepFile(f) { const b = await Store.addBlob(f, f.type || 'application/octet-stream'); Store.put('items', { id: uid('x'), kind: 'file', title: base(f.name), name: f.name, blob: b, size: f.size, folder: L.folder, created: Date.now(), updated: Date.now() }); }
async function fileDlg(i) {
  const box = el('div', {}, el('p', {}, 'أفتحه…')); dialog(i.title, box, [{ t: 'نزّلي الملف', main: 1, f: () => { closeDlg(); exportItem(i); } }, { t: 'إغلاق' }]);
  try {
    const b = await Store.getBlob(i.blob), x = FILE_EXT(i.name).toLowerCase();
    if (b.type.startsWith('video/') || /^(mp4|mov|m4v|webm)$/.test(x)) box.replaceChildren(el('video', { src: await Store.blobURL(i.blob), controls: true, playsInline: true, style: 'width:100%;border-radius:12px' }));
    else if (b.type.startsWith('audio/') || /^(mp3|m4a|wav|aac|ogg)$/.test(x)) box.replaceChildren(el('audio', { src: await Store.blobURL(i.blob), controls: true, style: 'width:100%' }));
    else if (/^(xlsx|xls|csv|ods|xlsm)$/.test(x)) {
      await lib('xlsx.min.js'); const w = XLSX.read(await b.arrayBuffer()); let html = ''; const v = el('div'); for (const n of w.SheetNames) { const rows = XLSX.utils.sheet_to_json(w.Sheets[n], { header: 1, raw: false, defval: '' }), t = el('table', { style: 'border-collapse:collapse;font-size:15px' }), k = Math.max(0, ...rows.map(r => r.length)); rows.slice(0, 500).forEach((r, y) => t.append(el('tr', {}, Array.from({ length: k }, (_, c) => el(y ? 'td' : 'th', { style: 'border:1px solid var(--line);padding:6px 9px;text-align:start' }, String(r[c] ?? '')))))); const h = el('h3'); h.textContent = n; const c = t.cloneNode(true); c.querySelectorAll('[style]').forEach(e => e.removeAttribute('style')); html += (w.SheetNames.length > 1 ? h.outerHTML : '') + `<table>${c.innerHTML}</table>`; v.append(h, el('div', { style: 'overflow-x:auto' }, t), rows.length > 500 ? el('p', {}, `تبين أول ٥٠٠ صف من ${ar(rows.length)}. الملف الكامل بزر التنزيل.`) : ''); }
      box.replaceChildren(el('button', { class: 'soft', style: 'border:1.5px solid var(--line)', onclick: async () => { closeDlg(); Doc.open(await Doc.create(i.title, html, i.folder)); } }, 'حوليه مستند تعدلين عليه'), v);
    } else box.replaceChildren(el('p', {}, `ملف ${FILE_EXT(i.name)}، حجمه ${ar(+(i.size / 1048576).toFixed(2))} ميجا. محفوظ عندج مثل ما هو. نزّليه عشان تفتحينه ببرنامجه.`));
  } catch { box.replaceChildren(el('p', {}, 'هالملف مو موجود على هالجهاز. افتحيه من الجهاز اللي ضفتيه منه.')); }
}

// taking files out
const loadPage = async p => (await Store.getContent(p.id, p.u || 0))?.d;
async function asFile(i) {
  if (i.kind === 'file') return [i.name, await Store.getBlob(i.blob)]; if (i.kind === 'doc') return [cleanName(i.title) + '.docx', await Doc.toWord(i.id)];
  return [cleanName(i.title) + '.pdf', await Ink.toPDF(i, loadPage, (a, b) => b > 5 && toast(`أجهز صفحة ${ar(a)} من ${ar(b)}`, 0))];
}
async function exportItem(i) { toast('أجهز الملف…', 0); try { offerFile(...await asFile(i)); } catch (e) { console.error(e); toast('ما ضبط الملف. تأكدي من النت وجربي مرة ثانية.'); } }
async function zipOut(I, name) {
  if (!I.length) return toast('ما في ملفات هني.'); L.sel = null; render(); if (I.length === 1) return exportItem(I[0]); await lib('jszip.min.js'); const z = new JSZip(), used = new Set(), bad = [];
  for (const [k, i] of I.entries()) { toast(`أجهز ${ar(k + 1)} من ${ar(I.length)}: ${i.title}`, 0); try { let [n, b] = await asFile(i); for (let c = 2; used.has(n); c++) n = n.replace(/( \d+)?(\.[^.]+)$/, ` ${c}$2`); used.add(n); z.file(n, b); } catch { bad.push(i.title); } }
  offerFile(cleanName(name) + '.zip', await z.generateAsync({ type: 'blob' })); if (bad.length) toast(`ما قدرت أجهز: ${bad.join('، ')}`, 8000);
}
async function backup() {
  toast('أجهز النسخة…', 0); await lib('jszip.min.js'); const z = new JSZip(), j = { v: 1, items: live(S.items), folders: live(S.folders), stickers: live(S.stickers), content: {}, blobs: {} }, bs = new Set(j.stickers.map(s => s.b)); let miss = 0;
  for (const i of j.items) { if (i.cover?.img) bs.add(i.cover.img); if (i.blob) bs.add(i.blob); for (const [c, u] of i.kind === 'doc' ? [[i.id, i.cu]] : (i.pages || []).map(p => [p.id, p.u])) { try { const r = await Store.getContent(c, u || 0); if (r) { j.content[c] = r; (r.d.items || []).forEach(t => t.b && t.t === 'i' && bs.add(t.b)); for (const m of (r.d.h || '').matchAll(/data-b="(\w+)"/g)) bs.add(m[1]); } } catch { miss++; } } (i.pages || []).forEach(p => p.pdf && bs.add(p.pdf.b)); }
  for (const b of bs) try { const f = await Store.getBlob(b); j.blobs[b] = f.type; z.file('files/' + b, f); } catch { miss++; }
  z.file('dafateri.json', JSON.stringify(j)); const d = new Date(); offerFile(`dafateri-backup-${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}.zip`, await z.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 3 } })); if (miss) toast(`ناقصها ${ar(miss)} ملف ما قدرت أوصل له.`, 7000);
}
const isBackup = async f => { try { await lib('jszip.min.js'); return !!(await JSZip.loadAsync(f)).file('dafateri.json'); } catch { return false; } };
async function bringBack(f) { toast('أرجع دفاترج…', 0); const z = await JSZip.loadAsync(f), j = JSON.parse(await z.file('dafateri.json').async('string')), n = await Store.restore(j, id => z.file('files/' + id)?.async('arraybuffer')); toast(n ? `رجع ${ar(n)} من النسخة.` : 'كل اللي بالنسخة موجود عندج من قبل.'); render(); }

// top bar
const VERSION = '٦'; let checkNew = null;
$('bNew').onclick = e => menu(e.currentTarget, [{ t: 'دفتر', i: 'book', f: newNote }, { t: 'مستند مكتوب', i: 'doc', f: newDoc }, { t: 'فولدر', i: 'folder', f: () => folderDlg() }, null, { t: 'ملف من الآيباد', i: 'import', f: () => bring() }, { t: 'صور من الألبوم', i: 'image', f: async () => bring(await pickFiles('image/*', true)) }]);
$('bMore').onclick = e => menu(e.currentTarget, [{ t: 'نزّلي نسخة احتياطية', i: 'save', f: backup }, { t: 'رجعي نسخة احتياطية', i: 'back2', f: async () => { const F = await pickFiles('', false); if (F[0]) await isBackup(F[0]) ? bringBack(F[0]) : toast('هالملف مو نسخة احتياطية من دفاتري.'); } }, L.tab === 'trash' && { t: 'فضّي السلة', i: 'trash', bad: 1, f: async () => { const I = live(S.items).filter(i => i.trash); if (I.length && await ask('تفضين السلة؟', `راح ينمسح ${ar(I.length)} نهائي.`, 'فضيها')) for (const i of I) await Store.purge(i); } }, null, { t: S.cloud === 'on' ? 'محفوظة بحسابج وعلى الجهاز' : 'محفوظة على هالجهاز', i: 'cover', f: () => toast(S.cloud === 'on' ? 'دفاترج خاصة فيج، وتفتح على أي جهاز تدخلين فيه بحسابج.' : 'دفاترج على هالجهاز بس. نزّلي نسخة احتياطية كل فترة.', 5000) }, checkNew && { t: `الإصدار ${VERSION}، دوري تحديث`, i: 'back2', f: checkNew }]);
$('bSort').onclick = e => menu(e.currentTarget, Object.entries(SORTS).map(([k, n]) => ({ t: n, f: () => { L.sort = k; try { localStorage.dafSort = k; } catch { } render(); } })));
$('bSel').onclick = () => { L.sel = L.sel ? null : new Set(); render(); };
$('q').oninput = e => { L.q = e.target.value.trim(); render(); };
$('lib').addEventListener('dragover', e => e.preventDefault()); $('lib').addEventListener('drop', e => { e.preventDefault(); bring([...e.dataTransfer.files]); });
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => e.preventDefault());
Store.on(w => w === 'sync' ? (S.cloud === 'on' && !$('grid').querySelector('.it') ? render() : syncNote()) : render());
{
  const hot = window.claude?.hot, start = async d => { await Store.init(); render(); if (d?.open && S.items.get(d.open)) openItem(d.open); };
  hot?.snapshot?.(() => { const o = Ed.id || Doc.id; if (Ed.id) Ed.save(); if (Doc.id) Doc.save(); return { open: o }; });
  hot?.ready ? hot.ready(start) : start(hot?.data);
  if (!window.claude && 'serviceWorker' in navigator && window.isSecureContext && document.querySelector('link[rel=manifest]')) {
    // installed version: works offline, and takes a new version only while she is on the shelf, never mid-writing
    navigator.serviceWorker.register('sw.js').then(r => {
      const had = !!navigator.serviceWorker.controller; let went = false;
      const take = () => { if (had && r.waiting && !Ed.id && !Doc.id && !$('dlg').open) r.waiting.postMessage('go'); };
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !went) { went = true; location.reload(); } });
      r.addEventListener('updatefound', () => r.installing?.addEventListener('statechange', () => setTimeout(take, 200)));
      Store.on(w => w === 'items' && take()); take();
      checkNew = async () => { toast('أدور تحديث…', 0); try { await r.update(); if (r.installing || r.waiting) { toast('فيه إصدار جديد، ينزل الحين ويفتح بروحه.', 8000); take(); } else toast(`عندج آخر إصدار (${VERSION}).`); } catch { toast('ما قدرت أدور تحديث. تأكدي من النت.'); } };
      addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => { }); });
    }).catch(() => { });
  }
}
