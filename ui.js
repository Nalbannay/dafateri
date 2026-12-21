// Small shared helpers: elements, icons, menus, dialogs, saving a file.
'use strict';
const $ = id => document.getElementById(id);
// for iPads on older systems
if (!Array.prototype.findLast) Object.defineProperty(Array.prototype, 'findLast', { configurable: true, writable: true, value(f) { for (let i = this.length - 1; i >= 0; i--) if (f(this[i], i, this)) return this[i]; } });
if (!window.HTMLDialogElement?.prototype.showModal) { const d = $('dlg'); Object.defineProperty(d, 'open', { get: () => d.hasAttribute('open') }); d.showModal = () => { d.setAttribute('open', ''); d.style.cssText = 'position:fixed;inset:0;margin:auto;height:fit-content;z-index:50;box-shadow:0 0 0 100vmax #2a0c1a80'; }; d.close = () => { if (d.hasAttribute('open')) { d.removeAttribute('open'); d.dispatchEvent(new Event('close')); } }; }
let errShown = 0;
addEventListener('error', e => { const m = String(e.message || ''); if (!m || /ResizeObserver|^Script error/.test(m) || errShown++) return; setTimeout(() => toast('صار خطأ بالبرنامج: ' + m.slice(0, 140) + '. صوري الشاشة وأرسليها لي.', 12000)); });
function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const k in props || {}) {
    const v = props[k];
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e[k] = v;
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c);
  return e;
}
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const ar = n => Number(n).toLocaleString('ar-EG');

const ICON = {
  search: '<circle cx="11" cy="11" r="7"/><path d="M16.5 16.5L21 21"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  dots: '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>',
  back: '<path d="M9 5l7 7-7 7"/>',
  undo: '<path d="M8 5L4 9l4 4"/><path d="M4 9h10a5.500 5.500 0 010 11h-4"/>',
  redo: '<path d="M16 5l4 4-4 4"/><path d="M20 9H10a5.500 5.500 0 000 11h4"/>',
  pages: '<rect x="3.500" y="4" width="7" height="7" rx="1.500"/><rect x="13.500" y="4" width="7" height="7" rx="1.500"/><rect x="3.500" y="14" width="7" height="7" rx="1.500"/><rect x="13.500" y="14" width="7" height="7" rx="1.500"/>',
  addpage: '<path d="M18 11V8l-5-5H6a1.500 1.500 0 00-1.500 1.500v15A1.500 1.500 0 006 21h5"/><path d="M13 3v5h5M17.500 14.500v7M14 18h7"/>',
  pen: '<path d="M4 20l1.200-4.600L16.500 4.100a2.100 2.100 0 013 0l.4.4a2.100 2.100 0 010 3L8.600 18.800z"/><path d="M14.500 6.200l3.300 3.300"/>',
  hl: '<path d="M8 15.500L6 13l8.500-9 5.500 5.500-9 8.500z"/><path d="M8 15.500l-3 4h5l1-1.500M13 21h7"/>',
  eraser: '<path d="M9 20l-5-5a1.800 1.800 0 010-2.500L13 3.500a1.800 1.800 0 012.500 0l5 5a1.800 1.800 0 010 2.500L11.500 20z"/><path d="M8.500 8.200l7.300 7.300M8 20h12"/>',
  lasso: '<path d="M7 15.500C4.500 14.300 3 12.500 3 10.500 3 6.900 7 4 12 4s9 2.900 9 6.500S17 17 12 17c-1 0-2-.1-2.900-.3" stroke-dasharray="3.200 2.600"/><circle cx="7.500" cy="17" r="2"/><path d="M7 19c0 1.500-1 2.500-2.500 2.500"/>',
  shape: '<rect x="3.500" y="10.500" width="10" height="10" rx="1.500"/><circle cx="15.500" cy="8.500" r="5"/>',
  text: '<path d="M5 7V4.500h14V7M12 4.500v15M9 19.500h6"/>',
  image: '<rect x="3" y="4.500" width="18" height="15" rx="2.500"/><circle cx="8.500" cy="10" r="1.700"/><path d="M4 17.500l5-4.500 3.500 3 3.500-4 4.500 4.500"/>',
  sticker: '<path d="M20.500 12.500A8.500 8.500 0 1111.500 3.500z"/><path d="M11.500 3.500c0 5 4 9 9 9M8 14.500c1.500 2.200 4.300 2.600 6.500 1M8.200 10.500h.01M13 11.500h.01"/>',
  hand: '<path d="M8 12V5.500a1.500 1.500 0 013 0V11V4a1.500 1.500 0 013 0v7V5.500a1.500 1.500 0 013 0V13v-3a1.500 1.500 0 013 0v5a6.500 6.500 0 01-6.500 6.500c-3 0-4.500-1.200-6-3.500l-3.200-4.800a1.600 1.600 0 012.600-1.800z"/>',
  finger: '<path d="M9 13V4.500a1.600 1.600 0 013.200 0V11l5 1.200A2.600 2.600 0 0119 15l-.8 4.200a2.500 2.500 0 01-2.400 2H11a3 3 0 01-2.400-1.200L5 15.200a1.500 1.500 0 012.300-1.900z"/><path d="M5.500 7.500A5 5 0 0110.500 2"/>',
  folder: '<path d="M3 7a2 2 0 012-2h4l2 2.500h8a2 2 0 012 2V17a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
  book: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M16 3v18M8 8h5"/>',
  doc: '<path d="M6 3h8l5 5v12a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1z"/><path d="M14 3v5h5M8.500 12.500h7M8.500 16.500h7"/>',
  import: '<path d="M12 3v11M7.500 10l4.500 4.500 4.500-4.500M4 16v3a2 2 0 002 2h12a2 2 0 002-2v-3"/>',
  export: '<path d="M12 15V3.500M7.500 8L12 3.500 16.500 8M4 13v6a2 2 0 002 2h12a2 2 0 002-2v-6"/>',
  star: '<path d="M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1 5.900-5.200-2.800-5.200 2.800 1-5.900-4.300-4.100 5.900-.8z"/>',
  mark: '<path d="M6.500 3.500h11a1 1 0 011 1v16l-6.500-4.700-6.500 4.700v-16a1 1 0 011-1z"/>',
  flip: '<rect x="3" y="5" width="8" height="14" rx="1.500"/><path d="M15 12h6M18.500 9l2.500 3-2.500 3"/>',
  trash: '<path d="M4 6.500h16M9 6V4h6v2M6.500 6.500l1 13.500h9l1-13.500M10 10.500v6M14 10.500v6"/>',
  copy: '<rect x="8.500" y="8.500" width="12" height="12" rx="2"/><path d="M15.500 5.500v-1a1 1 0 00-1-1h-10a1 1 0 00-1 1v10a1 1 0 001 1h1"/>',
  move: '<path d="M3 7a2 2 0 012-2h4l2 2.500h8a2 2 0 012 2V17a2 2 0 01-2 2H5a2 2 0 01-2-2zM15 13.500H9M11.500 11L9 13.500l2.500 2.500"/>',
  edit: '<path d="M4 20h16M6 16l1-3.500L15.500 4l3 3L10 15.500z"/>',
  cover: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M16 3v18"/><circle cx="10.500" cy="10" r="2.500"/>',
  save: '<path d="M6 19a4.500 4.500 0 01-.5-9 6.500 6.500 0 0112.600 1.200A4 4 0 0118 19M12 12v8M9 17l3 3 3-3"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>', down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>', back2: '<path d="M4 12a8 8 0 108-8 8 8 0 00-6 2.700L4 9M4 4v5h5"/>',
  paper: '<rect x="5" y="3" width="14" height="18" rx="1.500"/><path d="M8 8h8M8 12h8M8 16h8"/>',
  ul: '<path d="M4 7h11M4 12h11M4 17h11"/><circle cx="19.500" cy="7" r="1.300" fill="currentColor"/><circle cx="19.500" cy="12" r="1.300" fill="currentColor"/><circle cx="19.500" cy="17" r="1.300" fill="currentColor"/>',
  ol: '<path d="M4 7h10M4 12h10M4 17h10M19 5v4M18 15.500c2-1 2.600.6 1.400 1.600L18 18.500h2.600"/>',
  chk: '<path d="M4 7h9M4 17h9"/><rect x="16" y="4.500" width="5" height="5" rx="1.200"/><path d="M16 17l2 2 3.500-4"/>',
  ar: '<path d="M4 6h16M10 11h10M4 16h16M12 21h8"/>', ac: '<path d="M4 6h16M7 11h10M4 16h16M7 21h10"/>', al: '<path d="M4 6h16M4 11h10M4 16h16M4 21h8"/>', aj: '<path d="M4 6h16M4 11h16M4 16h16M4 21h16"/>',
  table: '<rect x="3.500" y="4.500" width="17" height="15" rx="1.500"/><path d="M3.500 9.500h17M3.500 14.500h17M12 4.500v15"/>'
};
const icon = (n, s = 24) => { const b = el('span'); b.innerHTML = `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`; return b.firstChild; };
document.querySelectorAll('[data-i]').forEach(e => e.replaceWith(icon(e.dataset.i)));

// menu: rows are {t,i,f,bad} or null for a rule; or pass one element
function menu(anchor, rows) {
  const m = $('menu');
  m.replaceChildren(...(Array.isArray(rows) ? rows.filter(r => r === null || r).map(r => r === null ? el('hr') :
    el('button', { class: r.bad && 'bad', onpointerdown: e => e.preventDefault(), onclick: () => { closeMenu(); r.f(); } }, r.i && icon(r.i, 22), r.t)) : [rows]));
  m.hidden = false;
  const a = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(innerWidth - w - 8, a.right - w)) + 'px';
  m.style.top = Math.max(8, a.bottom + h + 8 > innerHeight ? Math.max(8, Math.min(a.top - h - 6, innerHeight - h - 8)) : a.bottom + 6) + 'px';
}
const closeMenu = () => { $('menu').hidden = true; };
addEventListener('pointerdown', e => { if (!$('menu').hidden && !$('menu').contains(e.target)) { closeMenu(); } }, true);

function dialog(title, body, foot, small) {
  const d = $('dlg');
  d.className = small ? 'sm' : '';
  d.replaceChildren(el('h2', {}, title), ...[].concat(body), el('div', { class: 'foot' },
    foot.map(b => el('button', { class: b.main ? 'main' : 'soft', onclick: () => b.f ? b.f() : d.close() }, b.t))));
  if (!d.open) d.showModal();
  d.scrollTop = 0;
  return d;
}
const closeDlg = () => $('dlg').open && $('dlg').close();
const ask = (title, text, yes) => new Promise(r => {
  let v = false;
  const d = dialog(title, el('p', {}, text), [{ t: yes, main: 1, f: () => { v = true; d.close(); } }, { t: 'لا، خليه' }], 1);
  d.addEventListener('close', () => r(v), { once: true });
});
const askText = (title, value, ok = 'حفظ', ph = '') => new Promise(r => {
  let v = null;
  const i = el('input', { class: 'field', id: 'askText', value, placeholder: ph, 'aria-label': title });
  const go = () => { v = i.value.trim(); d.close(); };
  i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
  const d = dialog(title, i, [{ t: ok, main: 1, f: go }, { t: 'إلغاء' }], 1);
  i.focus(); i.select();
  d.addEventListener('close', () => r(v), { once: true });
});
let toastT;
function toast(t, ms = 3200) { const e = $('toast'); e.textContent = t; e.hidden = false; clearTimeout(toastT); if (ms) toastT = setTimeout(() => e.hidden = true, ms); }

function pickFiles(accept, multiple) {
  return new Promise(r => {
    const f = $('file');
    f.value = ''; f.accept = accept || ''; f.multiple = !!multiple;
    f.onchange = () => r([...f.files]);
    f.click();
  });
}
const libs = {};
const lib = n => libs[n] ||= new Promise((ok, no) => document.head.append(el('script', { src: 'lib/' + n, onload: ok, onerror: () => { delete libs[n]; no(Error('lib')); } })));

// Hand a finished file over: the Claude save sheet, the iPad share sheet, or a normal download.
const caps = {};
const cleanName = s => (s || 'دفتر').replace(/[\\/:*?"<>|#&'\n]+/g, ' ').trim().slice(0, 80) || 'دفتر';
function offerFile(name, blob) {
  $('toast').hidden = true;
  const mb = blob.size / 1048576;
  const d = dialog('الملف جاهز', el('p', {}, `${name} (${mb < .1 ? 'أقل من ٠٫١' : ar(+mb.toFixed(1))} ميجا)`), [{
    t: 'احفظي الملف', main: 1, f: async () => {
      try {
        if (caps.downloads) await caps.downloads.save({ filename: name, data: blob });
        else {
          const file = new File([blob], name, { type: blob.type });
          const ios = /iPad|iPhone/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
          if (ios && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
          else { const u = URL.createObjectURL(blob); el('a', { href: u, download: name }).click(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
        }
        d.close();
      } catch (e) {
        if (e?.code === 'declined' || e?.name === 'AbortError') return;
        toast(e?.code === 'host_unavailable' ? 'التطبيق هذا ما يقدر يحفظ ملفات. افتحي دفاتري من Safari واحفظيه من هناك.' : 'ما انحفظ الملف. جربي مرة ثانية.');
      }
    }
  }, { t: 'إلغاء' }], 1);
}
